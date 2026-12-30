// Builds the Windows app.
//
//   npm run windows              installer for the live website  → release/maternal-health-setup-<version>.exe
//   npm run windows -- --dir     only the program folder, without the installer (faster, to try it)
//   npm run windows -- --server=http://127.0.0.1:8787
//                                test build that works with the PHP server on this computer
//
// The version is in desktop/package.json. See README.md.

import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Arch, Platform, build } from 'electron-builder'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const serverUrl = args.find(a => a.startsWith('--server='))?.slice(9)
const dirOnly = args.includes('--dir')
const { version, serverUrl: live } = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop/package.json'), 'utf8'))
const electronVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/electron/package.json'), 'utf8')).version

execSync('npx vite build --mode desktop', { cwd: ROOT, stdio: 'inherit' })

const out = serverUrl ? 'release/windows-test' : 'release/windows'
await build({
  projectDir: ROOT,
  targets: Platform.WINDOWS.createTarget(dirOnly ? 'dir' : 'nsis', Arch.x64),
  publish: 'never',
  config: {
    // A test build is a separate program with its own records (Electron names their folder after productName)
    appId: serverUrl ? 'online.rhduer.anc.test' : 'online.rhduer.anc',
    productName: serverUrl ? 'Maternal Health TEST' : 'Maternal Health',
    electronVersion,
    npmRebuild: false,
    toolsets: { winCodeSign: '1.1.0' }, // the default one needs the right to create symbolic links
    directories: { app: 'desktop', output: out },
    files: ['*.cjs', 'prompt.*', 'www/**', '!node_modules/**'], // Vite has put the libraries into www/
    extraMetadata: serverUrl ? { serverUrl, name: 'maternal-health-test', productName: 'Maternal Health TEST' } : {},
    electronLanguages: ['en-US', 'en-GB'],
    // The program file cannot be used to run other code
    electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true, enableEmbeddedAsarIntegrityValidation: true },
    win: { icon: path.join(ROOT, 'public/favicon.ico') },
    nsis: {
      artifactName: `maternal-health-setup-\${version}${serverUrl ? '-test' : ''}.\${ext}`,
      oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, // no administrator needed
      deleteAppDataOnUninstall: false, // unsent changes survive an uninstall
      shortcutName: serverUrl ? 'Maternal Health TEST' : 'Maternal Health',
      license: path.join(ROOT, 'LICENSE'),
    },
  },
})

if (dirOnly) console.log(`\nProgram folder ready: ${out}/win-unpacked, server ${serverUrl || live}`)
else {
  const name = `maternal-health-setup-${version}${serverUrl ? '-test' : ''}.exe`
  const file = path.join(ROOT, 'release', name)
  fs.copyFileSync(path.join(ROOT, out, name), file)
  console.log(`\nWindows app ready: release/${name} (${(fs.statSync(file).size / 1024 / 1024).toFixed(0)} MB), server ${serverUrl || live}`)
}
