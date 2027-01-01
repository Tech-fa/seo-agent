import { dirname, join, relative, resolve, sep } from 'node:path';

const API_SRC = join(import.meta.dirname, '..', 'api', 'src');

/** Folder names from `api/src` down to the file. Starts with `..` when the file is outside it. */
function pathInApiSrc(file) {
  return relative(API_SRC, file).split(sep);
}

/** The file an import points to, or null when it is a package. `@/` is the alias in `api/tsconfig.json`. */
function resolveImport(importer, specifier) {
  if (specifier.startsWith('@/')) return join(API_SRC, specifier.slice(2));
  if (specifier.startsWith('.')) return resolve(dirname(importer), specifier);
  return null;
}

function findViolation(importer, target) {
  const [fromArea, fromPack] = pathInApiSrc(importer);
  const [toArea, toName] = pathInApiSrc(target);
  if (fromArea === 'agents' && toArea === 'core' && toName !== 'sdk') return 'packToCore';
  if (fromArea === 'agents' && toArea === 'agents' && toName !== fromPack) return 'packToPack';
  if (fromArea === 'core' && toArea === 'agents') return 'coreToPack';
  return null;
}

/**
 * Keeps agent packs and core apart (NFR-EXT-01). It compares full paths, because the text of an import is not
 * enough: `../agents/x` is core's own registry in one folder and a pack in another. Full paths also make the result
 * the same from every folder ESLint is started in.
 */
export const packBoundary = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      packToCore: 'Packs may import from the platform only through api/src/core/sdk.',
      packToPack: 'Packs must not import from another pack.',
      coreToPack: 'Core code must not import agent packs.',
    },
  },
  create(context) {
    function check({ source }) {
      if (typeof source?.value !== 'string') return;
      const target = resolveImport(context.filename, source.value);
      const messageId = target && findViolation(context.filename, target);
      if (messageId) context.report({ node: source, messageId });
    }
    return {
      ImportDeclaration: check,
      ImportExpression: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      TSImportType: check,
    };
  },
};
