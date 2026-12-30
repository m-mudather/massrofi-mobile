/**
 * Generates the Google Play icon and bilingual feature graphics.
 * Requires the website dependencies and Google Chrome on macOS.
 * Set CHROME_PATH to use another Chromium executable.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const sharp = require('../../ui/node_modules/sharp')

async function main () {
	const root = path.resolve(__dirname, '..')
	const store = path.join(root, 'store')
	fs.mkdirSync(store, { recursive: true })
	await sharp(path.join(root, 'assets/icon.png'))
		.resize(512, 512)
		.ensureAlpha()
		.png()
		.toFile(path.join(store, 'icon-512.png'))

	const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'masareefi-store-'))
	const chrome = process.env.CHROME_PATH ||
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
	const fontRoot = path.join(
		root, 'node_modules/@expo-google-fonts/ibm-plex-sans-arabic',
	)
	const regular = path.join(fontRoot, '400Regular/IBMPlexSansArabic_400Regular.ttf')
	const bold = path.join(fontRoot, '700Bold/IBMPlexSansArabic_700Bold.ttf')
	const logo = fs.readFileSync(
		path.join(root, 'assets/android-icon-foreground.png'),
	).toString('base64')

	try {
		for (const lang of ['en', 'ar']) {
			const ar = lang === 'ar'
			const html = `<!doctype html><html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><style>
@font-face{font-family:Plex;src:url('file://${regular}');font-weight:400}
@font-face{font-family:Plex;src:url('file://${bold}');font-weight:700}
*{box-sizing:border-box}html,body{margin:0;width:1024px;height:500px;overflow:hidden}
body{background:linear-gradient(125deg,#0a7a5c,#044636);font-family:Plex,sans-serif;color:white;position:relative}
.circle{position:absolute;width:560px;height:560px;border-radius:50%;border:70px solid rgba(255,255,255,.06);inset-inline-end:-150px;top:-30px}
.content{position:relative;display:flex;align-items:center;justify-content:space-between;height:100%;padding:60px 76px;gap:30px}
h1{font-size:76px;line-height:1.25;margin:0 0 18px;font-weight:700}
p{font-size:32px;line-height:1.5;margin:0;max-width:540px}
.tag{display:inline-block;margin-top:28px;padding:8px 20px;border-radius:30px;background:#fbb721;color:#123b2e;font-size:21px;font-weight:700}
.logo{width:260px;height:260px;flex:none;border-radius:60px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center}
img{width:260px;height:260px}
</style></head><body><div class="circle"></div><div class="content">
<div><h1>${ar ? 'مصاريفي' : 'Masareefi'}</h1>
<p>${ar ? 'تابع مصروفاتك ونظّم ميزانيتك، حتى دون اتصال بالإنترنت.' : 'Track your spending and plan your budget, even when you are offline.'}</p>
<div class="tag">${ar ? 'حساب واحد على الهاتف والويب' : 'One account on mobile and web'}</div></div>
<div class="logo"><img src="data:image/png;base64,${logo}" alt=""></div>
</div></body></html>`
			const input = path.join(temp, `${lang}.html`)
			const output = path.join(temp, `${lang}.png`)
			fs.writeFileSync(input, html)
			execFileSync(chrome, [
				'--headless=new',
				'--no-first-run',
				'--hide-scrollbars',
				`--user-data-dir=${path.join(temp, 'chrome')}`,
				'--force-device-scale-factor=1',
				'--window-size=1024,500',
				`--screenshot=${output}`,
				`file://${input}`,
			], { stdio: 'ignore', timeout: 30000 })
			await sharp(output)
				.resize(1024, 500)
				.flatten({ background: '#0a7a5c' })
				.removeAlpha()
				.png()
				.toFile(path.join(store, `feature-graphic-${lang}.png`))
		}
	} finally {
		fs.rmSync(temp, { recursive: true, force: true })
	}
}

main().catch((err) => {
	console.error(err)
	process.exitCode = 1
})
