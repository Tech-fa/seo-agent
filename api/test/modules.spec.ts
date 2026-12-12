import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CORE_ROOT = join(__dirname, '..', 'src', 'core');

const EXPECTED_MODULES = [
  'store',
  'workspaces',
  'agents',
  'instances',
  'tasks',
  'loop',
  'agent-session',
  'tools',
  'connections',
  'browser',
  'mail',
  'git',
  'approvals',
  'changes',
  'views',
] as const;

function listTsFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const name of entries) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'sdk') continue;
      files.push(...listTsFiles(full));
    } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
      files.push(full);
    }
  }
  return files;
}

function moduleFromImport(specifier: string): string | null {
  const coreMatch = specifier.match(/(?:^|\/)core\/([^/]+)/);
  return coreMatch?.[1] ?? null;
}

function isAllowedCrossModuleImport(
  fromModule: string,
  specifier: string,
  importingModule: string | null,
): boolean {
  if (!importingModule || importingModule === fromModule) {
    return true;
  }
  return (
    specifier.endsWith('.service.interface') ||
    specifier.includes('.service.interface')
  );
}

describe('core module skeletons (NFR-MNT-02)', () => {
  it('has 15 modules with module files and service interfaces', () => {
    const dirs = readdirSync(CORE_ROOT).filter((name) => {
      const full = join(CORE_ROOT, name);
      return statSync(full).isDirectory() && name !== 'sdk';
    });
    expect(dirs.sort()).toEqual([...EXPECTED_MODULES].sort());

    for (const mod of EXPECTED_MODULES) {
      const dir = join(CORE_ROOT, mod);
      expect(statSync(join(dir, `${mod}.module.ts`)).isFile()).toBe(true);
      expect(
        statSync(join(dir, `${mod}.service.interface.ts`)).isFile(),
      ).toBe(true);
      const ifaceSource = readFileSync(
        join(dir, `${mod}.service.interface.ts`),
        'utf8',
      );
      expect(ifaceSource).toMatch(/export interface I\w+Service/);
    }
  });

  it('has no deep imports between core modules', () => {
    const violations: string[] = [];
    const importRe =
      /from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

    for (const mod of EXPECTED_MODULES) {
      const modDir = join(CORE_ROOT, mod);
      for (const file of listTsFiles(modDir)) {
        const source = readFileSync(file, 'utf8');
        let match: RegExpExecArray | null;
        importRe.lastIndex = 0;
        while ((match = importRe.exec(source)) !== null) {
          const specifier = match[1] ?? match[2];
          if (!specifier) continue;
          const targetModule = moduleFromImport(specifier);
          if (
            !isAllowedCrossModuleImport(mod, specifier, targetModule)
          ) {
            violations.push(`${file} -> ${specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});