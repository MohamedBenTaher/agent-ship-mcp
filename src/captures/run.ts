import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { type Finding, finding, type Project, sha256 } from '../domain.js';
import { inferLocaleFromPath } from '../locales.js';
import { appScreensDir } from '../project/paths.js';

const execFileAsync = promisify(execFile);

export const CAPTURE_DIRECTORIES = [
  'screenshots',
  'assets/screenshots',
  'design/screenshots',
  'fastlane/screenshots',
  'docs/screenshots',
  'artifacts/screenshots',
];

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg']);

export type CapturedImage = {
  id: string;
  path: string;
  width: number;
  height: number;
  sha256: string;
  /** Locale inferred from the file path, when the path carries one. */
  locale?: string;
};

export type CaptureRun = {
  provider: 'directory' | 'command' | 'auto';
  directory?: string;
  command?: string;
  captures: CapturedImage[];
  findings: Finding[];
  output?: string;
  durationMs: number;
};

export async function captureFromProject(project: Project): Promise<CaptureRun> {
  const startedAt = Date.now();
  const config = project.storeHints.captures;
  const findings: Finding[] = [];
  if (!config) {
    const directory = ensureScreensDir(project.root);
    if (listImages(directory).length === 0) {
      const fallback = findCaptureDirectory(project.root);
      if (fallback && fallback !== directory) {
        copyImagesInto(fallback, directory);
      }
    }
    const captures = await scanDirectory(directory, findings, project.locales);
    if (captures.length === 0) {
      findings.push(
        finding({
          id: 'capture.directory.missing',
          severity: 'blocker',
          store: 'project',
          stage: 'assets',
          message: `No screenshots were found in ${directory}.`,
          fix: `Drop PNG/JPEG screenshots into ${directory}, or configure a capture command in agentship.project.json.`,
        }),
      );
    }
    return {
      provider: 'auto',
      directory,
      captures,
      findings,
      durationMs: Date.now() - startedAt,
    };
  }

  if (config.provider === 'directory') {
    const directory = config.directory
      ? path.resolve(project.root, config.directory)
      : ensureScreensDir(project.root);
    if (!existsSync(directory)) {
      findings.push(
        finding({
          id: 'capture.directory.missing',
          severity: 'blocker',
          store: 'project',
          stage: 'assets',
          message: `Configured capture directory ${directory} does not exist.`,
          fix: 'Create the directory and add screenshots, or point captures.directory at it.',
        }),
      );
      return {
        provider: 'directory',
        directory,
        captures: [],
        findings,
        durationMs: Date.now() - startedAt,
      };
    }
    return {
      provider: 'directory',
      directory,
      captures: await scanDirectory(directory, findings, project.locales),
      findings,
      durationMs: Date.now() - startedAt,
    };
  }

  if (!config.command) {
    findings.push(
      finding({
        id: 'capture.command.missing',
        severity: 'blocker',
        store: 'project',
        stage: 'assets',
        message: 'captures.provider is "command" but captures.command is empty.',
        fix: 'Set captures.command to a shell command that writes images into $AGENTSHIP_CAPTURE_OUT.',
      }),
    );
    return { provider: 'command', captures: [], findings, durationMs: Date.now() - startedAt };
  }

  const output = ensureScreensDir(project.root);
  clearPreviousCaptures(output);
  const env = {
    ...process.env,
    AGENTSHIP_CAPTURE_OUT: output,
    AGENTSHIP_PROJECT_ROOT: project.root,
    AGENTSHIP_CAPTURE_DEVICE: config.device ?? '',
  };
  try {
    const result = await execFileAsync('sh', ['-c', config.command], {
      cwd: project.root,
      env,
      timeout: config.timeoutMs ?? 10 * 60 * 1000,
      maxBuffer: 4 * 1024 * 1024,
    });
    if (result.stdout.trim()) {
      findings.push(
        finding({
          id: 'capture.command.output',
          severity: 'warning',
          store: 'project',
          stage: 'assets',
          message: `Capture command output: ${result.stdout.trim().slice(0, 800)}`,
          fix: 'No action needed; this is recorded so the run is auditable.',
        }),
      );
    }
  } catch (error) {
    findings.push(
      finding({
        id: 'capture.command.failed',
        severity: 'blocker',
        store: 'project',
        stage: 'assets',
        message: `Capture command failed: ${error instanceof Error ? error.message.slice(0, 800) : String(error)}`,
        fix: 'Run the command directly, fix it, then retry capture_screenshots.',
      }),
    );
  }
  const captures = await scanDirectory(output, findings, project.locales);
  if (captures.length === 0) {
    findings.push(
      finding({
        id: 'capture.empty',
        severity: 'blocker',
        store: 'project',
        stage: 'assets',
        message: 'The capture command finished but wrote no PNG or JPEG images.',
        fix: 'Write images into $AGENTSHIP_CAPTURE_OUT, for example with takeScreenshot/maestro or a Flutter integration test.',
      }),
    );
  }
  return {
    provider: 'command',
    command: config.command,
    captures,
    findings,
    output,
    durationMs: Date.now() - startedAt,
  };
}

async function scanDirectory(
  directory: string,
  findings: Finding[],
  knownLocales: string[] = [],
): Promise<CapturedImage[]> {
  const files: string[] = [];
  const walk = (current: string, depth: number): void => {
    if (depth > 2 || !existsSync(current)) {
      return;
    }
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'rendered') {
          walk(full, depth + 1);
        }
      } else if (IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(full);
      }
    }
  };
  walk(directory, 0);
  const captures: CapturedImage[] = [];
  const perLocale = new Map<string, number>();
  const usedIds = new Set<string>();
  for (const file of files.sort()) {
    const locale = inferLocaleFromPath(file, knownLocales);
    const bucket = locale ?? '';
    if ((perLocale.get(bucket) ?? 0) >= 10) {
      continue;
    }
    try {
      const meta = await sharp(file).metadata();
      if (!meta.width || !meta.height) {
        findings.push(
          finding({
            id: 'capture.unreadable',
            severity: 'warning',
            store: 'project',
            stage: 'assets',
            message: `${file} has no readable dimensions and was skipped.`,
            fix: 'Replace it with a PNG or JPEG the renderer can read.',
          }),
        );
        continue;
      }
      perLocale.set(bucket, (perLocale.get(bucket) ?? 0) + 1);
      let id = captureId(file, locale, captures.length + 1);
      if (usedIds.has(id)) {
        id = `${id}-${captures.length + 1}`;
      }
      usedIds.add(id);
      captures.push({
        id,
        path: file,
        width: meta.width,
        height: meta.height,
        sha256: sha256(readFileSync(file)),
        ...(locale ? { locale } : {}),
      });
    } catch {
      findings.push(
        finding({
          id: 'capture.unreadable',
          severity: 'warning',
          store: 'project',
          stage: 'assets',
          message: `${file} could not be read and was skipped.`,
          fix: 'Replace it with a PNG or JPEG file.',
        }),
      );
    }
  }
  return captures;
}

function captureId(file: string, locale: string | undefined, index: number): string {
  const base = path
    .basename(file, path.extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const stem = base.length > 0 ? base : `capture-${index}`;
  if (!locale) {
    return stem;
  }
  const tag = locale.toLowerCase().replace('_', '-');
  return stem.endsWith(tag) ? stem : `${tag}-${stem}`;
}

/** A capture command run owns the output directory: earlier captures must not join this set. */
function clearPreviousCaptures(directory: string): void {
  for (const entry of readdirSync(directory)) {
    if (entry !== 'rendered') {
      rmSync(path.join(directory, entry), { recursive: true, force: true });
    }
  }
}

function ensureScreensDir(root: string): string {
  const directory = appScreensDir(root);
  mkdirSync(directory, { recursive: true });
  return directory;
}

function listImages(directory: string): string[] {
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory).filter((name) =>
    IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()),
  );
}

function copyImagesInto(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of listImages(from)) {
    copyFileSync(path.join(from, name), path.join(to, name));
  }
}

function findCaptureDirectory(root: string): string | undefined {
  for (const candidate of CAPTURE_DIRECTORIES) {
    const directory = path.join(root, candidate);
    if (!existsSync(directory)) {
      continue;
    }
    const images = readdirSync(directory).filter((name) =>
      IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()),
    );
    if (images.length > 0) {
      return directory;
    }
  }
  return undefined;
}
