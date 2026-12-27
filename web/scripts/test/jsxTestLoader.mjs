import { readFile, stat } from 'node:fs/promises'
import { transformWithEsbuild } from 'vite'

const sourceRootURL = new URL('../../src/', import.meta.url).href

async function resolveSourceURL(baseURL) {
  const candidates = [
    baseURL,
    `${baseURL}.js`,
    `${baseURL}.jsx`,
    `${baseURL}.mjs`,
    `${baseURL}/index.js`,
    `${baseURL}/index.jsx`,
    `${baseURL}/index.mjs`,
  ]
  for (const candidate of candidates) {
    try {
      if ((await stat(new URL(candidate))).isFile()) return candidate
    } catch {}
  }
  return baseURL
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    return {
      url: await resolveSourceURL(
        new URL(specifier.slice(2), sourceRootURL).href
      ),
      shortCircuit: true,
    }
  }
  try {
    return await nextResolve(specifier, context)
  } catch (error) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file:')
    ) {
      const baseURL = new URL(specifier, context.parentURL).href
      const resolvedURL = await resolveSourceURL(baseURL)
      if (resolvedURL !== baseURL) {
        return { url: resolvedURL, shortCircuit: true }
      }
    }
    throw error
  }
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && /\.md\?raw$/u.test(url)) {
    const source = await readFile(new URL(url), 'utf8')
    return {
      format: 'module',
      source: `export default ${JSON.stringify(source)}`,
      shortCircuit: true,
    }
  }
  if (/\.(?:css|less|scss|sass)$/u.test(url)) {
    return { format: 'module', source: 'export default {}', shortCircuit: true }
  }
  if (url.startsWith(sourceRootURL) && /\.(?:jsx|js|mjs)$/u.test(url)) {
    const source = await readFile(new URL(url), 'utf8')
    // Keep plain ESM native. Test workers have neither a DEV preview session
    // nor a production build identity. Browser scenarios cover those modes.
    if (url.endsWith('.mjs') && !source.includes('import.meta.env')) {
      return nextLoad(url, context)
    }
    const transformed = await transformWithEsbuild(source, url, {
      loader: 'jsx',
      jsx: 'automatic',
      target: 'esnext',
      define: {
        'import.meta.env': JSON.stringify({
          MODE: 'test',
          DEV: false,
          PROD: false,
          SSR: false,
        }),
      },
    })
    return {
      format: 'module',
      source: transformed.code,
      shortCircuit: true,
    }
  }
  return nextLoad(url, context)
}
