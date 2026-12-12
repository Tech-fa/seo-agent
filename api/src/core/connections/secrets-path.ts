import { join } from 'node:path';
import { resolveAppHome } from '../../config/app.config';

export function secretsFilePath(appHome = resolveAppHome()): string {
  return join(appHome, 'secrets.json');
}