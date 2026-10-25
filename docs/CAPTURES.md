# Capture providers

The renderer draws store screenshots from **captures** (real images of your app). It never launches a simulator or invents UI. Two providers bring captures in, both configured in `agentship.project.json` under `captures`. A configured provider is executed by the `capture_screenshots` tool and by `npm run dogfood -- --capture`.

## Directory provider

You screenshot the running app yourself (simulator, emulator, device) and drop the images in a folder:

```json
{
  "captures": { "provider": "directory", "directory": "screenshots" }
}
```

`capture_screenshots` scans the folder (recursively, up to two levels), reads PNG/JPEG dimensions, hashes each file, and stores the set. If `captures` is absent, common folders are auto-detected: `screenshots/`, `assets/screenshots/`, `design/screenshots/`, `fastlane/screenshots/`, `docs/screenshots/`, `artifacts/screenshots/`.

## Command provider

A shell command runs in the app root. It must write PNG/JPEG files into `$AGENTSHIP_CAPTURE_OUT`; the tool reads that directory afterwards. The command comes only from your `agentship.project.json`; it is printed back and its output is recorded as a finding. The default timeout is 10 minutes.

```json
{
  "captures": {
    "provider": "command",
    "command": "bash scripts/capture-store-shots.sh",
    "timeoutMs": 600000,
    "device": "iPhone 15"
  }
}
```

Environment available to the command: `AGENTSHIP_CAPTURE_OUT`, `AGENTSHIP_PROJECT_ROOT`, `AGENTSHIP_CAPTURE_DEVICE`.

### Maestro (React Native / Expo)

Keep your flows, add a capture flow that calls `takeScreenshot`, then have the command collect those files:

```yaml
# .maestro/capture.yaml
appId: com.example.app
---
- launchApp
- takeScreenshot: home
- tapOn: "Saved"
- takeScreenshot: saved
```

```json
{
  "captures": {
    "provider": "command",
    "command": "maestro test .maestro/capture.yaml && cp .maestro/screenshots/*.png \"$AGENTSHIP_CAPTURE_OUT/\" 2>/dev/null || cp screenshots/*.png \"$AGENTSHIP_CAPTURE_OUT/\""
  }
}
```

Check where your Maestro version writes `takeScreenshot` output (the path changed across releases) and adjust the `cp` source. The agent does not guess your app ids or navigation; you write the flow.

### Flutter

`integration_test` can take screenshots through `IntegrationTestWidgetsFlutterBinding.takeScreenshot`, saved by a driver. Sketch:

```dart
// integration_test/capture_test.dart
final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
testWidgets('capture store shots', (tester) async {
  await tester.pumpWidget(const MyApp());
  await tester.pumpAndSettle();
  await binding.takeScreenshot('home');
});
```

```dart
// test_driver/integration_test.dart
import 'dart:io';
import 'package:integration_test/integration_test_driver.dart';
Future<void> main() => integrationDriver(
  onScreenshot: (name, bytes, [args]) async {
    final dir = Platform.environment['AGENTSHIP_CAPTURE_OUT']!;
    await File('$dir/$name.png').writeAsBytes(bytes);
    return true;
  },
);
```

```json
{
  "captures": {
    "provider": "command",
    "command": "flutter drive --driver=test_driver/integration_test.dart --target=integration_test/capture_test.dart -d \"$AGENTSHIP_CAPTURE_DEVICE\""
  }
}
```

Golden tests (`flutter test --update-goldens`) are not app captures; they render widgets, not the store UI, so do not point the provider at goldens.

### Detox and other E2E frameworks

Any command works if it saves images into `$AGENTSHIP_CAPTURE_OUT`. For Detox, call `await device.takeScreenshot('home')` in a test and copy the artifacts:

```json
{
  "captures": {
    "provider": "command",
    "command": "detox test -c ios.sim.debug && cp artifacts/*.png \"$AGENTSHIP_CAPTURE_OUT/\""
  }
}
```

## Prompt-driven flow generation

Instead of hand-writing the flow, ask the client agent to generate it from a prompt, then fill the TODOs and run the provider:

```text
generate_capture_flow
  prompt: "home list, then the saved tab, then settings"
  provider: maestro | flutter | detox
```

This writes the scaffold with the correct `$AGENTSHIP_CAPTURE_OUT` wiring, keeps one `takeScreenshot` per screen, and returns the exact run command plus the `captures` config to add to `agentship.project.json`. For Flutter it writes both the `integration_test` and the `test_driver` driver; for Maestro it writes a `.maestro/agentship-capture.yaml`; for Detox an `e2e/agentship-capture.e2e.js`. The prompt is embedded as a comment so the agent can expand it into concrete taps. Without an MCP client, run the same generator from a terminal inside the MCP checkout:

```bash
npm run capture:flow -- --prompt "home list, then settings" --provider maestro --app /path/to/app
```

The generator only **writes** the flow file — no screenshots exist yet. To produce them, run the flow (the provider command does this), with a booted simulator and the app installed:

```bash
# manual equivalent (set AGENTSHIP_CAPTURE_OUT to a writable dir first)
maestro test .maestro/agentship-capture.yaml --debug-output "$AGENTSHIP_CAPTURE_OUT/artifacts"
```

or, end to end: `capture_screenshots` (MCP) / `npm run dogfood -- --capture`, which executes the configured command and copies the PNGs into `$AGENTSHIP_CAPTURE_OUT`. Then `render_screenshots` turns them into store-sized assets.

## After capture

```bash
# from the app repo
sh /path/to/agent-ship-mcp/scripts/dogfood.sh --capture
```

Then in the MCP client:

1. `capture_screenshots` (runs the provider, stores the set)
2. `render_screenshots` with no captures/captions — it uses the stored set and captions from the project identity
3. `render_feature_graphic` with no locale/headline — same defaults

Pass `captures` explicitly when you want a different subset or custom captions. The tool never deletes your files; it stores paths and hashes.
