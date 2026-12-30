import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { registerHooks } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Resolve extensionless TypeScript imports used by Metro and TypeScript.
registerHooks({
	resolve (specifier, context, nextResolve) {
		try {
			return nextResolve(specifier, context)
		} catch (err) {
			if (
				err &&
				err.code === 'ERR_MODULE_NOT_FOUND' &&
				(specifier.startsWith('.') || specifier.startsWith('/')) &&
				context.parentURL
			) {
				const base = fileURLToPath(new URL(specifier, context.parentURL))
				for (const suffix of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
					const candidate = base + suffix
					if (existsSync(candidate) && statSync(candidate).isFile()) {
						return nextResolve(pathToFileURL(candidate).href, context)
					}
				}
			}
			throw err
		}
	},
})


// Transpile local TypeScript, including type-only imports written as values.
registerHooks({
	load (url, context, nextLoad) {
		if (
			url.startsWith('file:') &&
			/\.tsx?$/.test(url) &&
			!url.includes('/node_modules/')
		) {
			const filename = fileURLToPath(url)
			const source = readFileSync(filename, 'utf8')
			const result = ts.transpileModule(source, {
				fileName: filename,
				compilerOptions: {
					module: ts.ModuleKind.ESNext,
					target: ts.ScriptTarget.ES2022,
					jsx: ts.JsxEmit.ReactJSX,
					esModuleInterop: true,
					sourceMap: false,
				},
			})
			return {
				format: 'module',
				source: result.outputText,
				shortCircuit: true,
			}
		}
		return nextLoad(url, context)
	},
})
