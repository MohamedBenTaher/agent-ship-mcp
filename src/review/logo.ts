/**
 * AgentShip MCP mark: a sail and hull over a launch arc, inside a rounded tile.
 * Inline SVG so the review page stays a single offline file.
 */
export function agentshipLogo(size = 36, idSuffix = 'a'): string {
  const gradient = `as-g-${idSuffix}`;
  return [
    `<svg class="as-logo" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="AgentShip MCP" xmlns="http://www.w3.org/2000/svg">`,
    `<defs><linearGradient id="${gradient}" x1="0" y1="0" x2="1" y2="1">`,
    '<stop offset="0" stop-color="#ff7a3d"/><stop offset="1" stop-color="#e8431a"/>',
    '</linearGradient></defs>',
    `<rect width="64" height="64" rx="16" fill="url(#${gradient})"/>`,
    '<path d="M33 12 L33 41 L16 41 Z" fill="#fff"/>',
    '<path d="M36 18 L49 41 L36 41 Z" fill="#fff" fill-opacity="0.72"/>',
    '<path d="M12 45 H52 L46 52 H18 Z" fill="#1b1410"/>',
    '<circle cx="50" cy="14" r="3" fill="#fff"/>',
    '<circle cx="42" cy="9" r="2" fill="#fff" fill-opacity="0.7"/>',
    '</svg>',
  ].join('');
}
