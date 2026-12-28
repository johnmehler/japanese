import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoutes = path.join(rootDir, 'src', 'routes');
const desktopRoutes = path.join(rootDir, 'src', '.desktop-routes');

const EXCLUDED_DIRS = new Set(['api', 'auth']);
const EXCLUDED_FILES = new Set(['+layout.server.ts', '+page.server.ts', '+server.ts']);

function syncDesktopRoutes() {
	fs.rmSync(desktopRoutes, { recursive: true, force: true });
	fs.mkdirSync(desktopRoutes, { recursive: true });

	function copyDir(from, to) {
		for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
			if (entry.isDirectory()) {
				if (from === srcRoutes && EXCLUDED_DIRS.has(entry.name)) continue;
				const nextTo = path.join(to, entry.name);
				fs.mkdirSync(nextTo, { recursive: true });
				copyDir(path.join(from, entry.name), nextTo);
			} else {
				if (EXCLUDED_FILES.has(entry.name) || entry.name.endsWith('.server.ts')) continue;
				const srcFile = path.join(from, entry.name);
				const dstFile = path.join(to, entry.name);
				if (from === srcRoutes && entry.name === '+layout.ts') {
					const original = fs.readFileSync(srcFile, 'utf8');
					const spaFlags = '\nexport const ssr = false;\nexport const prerender = false;\n';
					fs.writeFileSync(dstFile, original + spaFlags, 'utf8');
				} else {
					fs.copyFileSync(srcFile, dstFile);
				}
			}
		}
	}

	copyDir(srcRoutes, desktopRoutes);
}

function cleanup() {
	try {
		fs.rmSync(desktopRoutes, { recursive: true, force: true });
	} catch {
		// ignore cleanup race
	}
}

const mode = process.argv[2] === 'dev' ? 'dev' : 'build';
syncDesktopRoutes();

const viteBin = path.join(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');
const viteArgs = mode === 'dev' ? ['dev', '--port', '5174', '--strictPort'] : ['build'];

let watcher = null;
if (mode === 'dev') {
	let debounce = null;
	try {
		watcher = fs.watch(srcRoutes, { recursive: true }, () => {
			if (debounce) clearTimeout(debounce);
			debounce = setTimeout(() => {
				try {
					syncDesktopRoutes();
				} catch {
					// ignore mid-save errors
				}
			}, 120);
		});
	} catch {
		// recursive watch optional
	}
}

const child = spawn(viteBin, viteArgs, {
	cwd: rootDir,
	stdio: 'inherit',
	shell: process.platform === 'win32',
	env: { ...process.env, TAURI_BUILD: '1' }
});

const stop = (code = 0) => {
	try {
		watcher?.close();
	} catch {
		// ignore
	}
	cleanup();
	process.exit(code);
};

process.on('SIGINT', () => {
	child.kill('SIGINT');
	stop(130);
});
process.on('SIGTERM', () => {
	child.kill('SIGTERM');
	stop(143);
});

child.on('exit', (code) => {
	stop(code ?? 1);
});
