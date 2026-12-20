import { Renderer, type Node as TakumiNode } from '@takumi-rs/core';
import type { SatoriNode } from './story.js';

/**
 * The render trees are authored as Satori-shaped nodes; Takumi consumes
 * explicit container/text/image nodes. Text children become TextNodes so
 * whitespace and wrapping follow CSS rules.
 */
export function toTakumiNode(node: SatoriNode): TakumiNode {
  const props = node.props as Record<string, unknown>;
  const style = (props.style ?? {}) as Record<string, unknown>;
  if (node.type === 'img') {
    return {
      type: 'image',
      src: String(props.src ?? ''),
      width: typeof props.width === 'number' ? props.width : undefined,
      height: typeof props.height === 'number' ? props.height : undefined,
      style: style as never,
    };
  }
  const raw = props.children;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const children: TakumiNode[] = [];
  for (const child of list) {
    if (typeof child === 'string' || typeof child === 'number') {
      const text = String(child);
      if (text.length > 0) {
        children.push({ type: 'text', text });
      }
    } else if (child && typeof child === 'object') {
      children.push(toTakumiNode(child as SatoriNode));
    }
  }
  return { type: 'container', style: style as never, children };
}

export async function renderTakumi(
  tree: SatoriNode,
  options: {
    width: number;
    height: number;
    fonts: Array<{ name: string; data: Buffer; weight: number }>;
  },
): Promise<Buffer> {
  const renderer = new Renderer();
  return renderer.render(toTakumiNode(tree), {
    width: options.width,
    height: options.height,
    format: 'png',
    fonts: options.fonts.map((font) => ({
      name: font.name,
      data: font.data,
      weight: font.weight,
      style: 'normal' as const,
    })),
  });
}
