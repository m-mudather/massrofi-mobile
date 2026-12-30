const sharp = require('../../ui/node_modules/sharp')
const path = require('path')

async function main () {
	const root = path.resolve(__dirname, '..')
	const dest = (name) => path.join(root, 'assets', name)
	const source = path.resolve(__dirname, '../../ui/public/icon-512.png')
	const { data, info } = await sharp(source)
		.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
	const w = info.width
	const h = info.height
	const fg = Buffer.alloc(data.length)
	const mono = Buffer.alloc(data.length)

	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4
			if (x < 110 || x > 425 || y < 90 || y > 410) continue
			const r = data[i], g = data[i + 1], b = data[i + 2]
			const yellow = r > 40 && b < r * 0.7 && g < r * 0.95
			const target = yellow ? [251, 183, 33] : [255, 255, 255]
			let a = (r - 8) / (target[0] - 8)
			a = Math.max(0, Math.min(1, a))
			if (a < 0.05) a = 0
			fg[i] = target[0]
			fg[i + 1] = target[1]
			fg[i + 2] = target[2]
			fg[i + 3] = Math.round(a * 255)
			mono[i] = mono[i + 1] = mono[i + 2] = 255
			mono[i + 3] = fg[i + 3]
		}
	}
	const raw = { width: w, height: h, channels: 4 }
	const layer = async (buf, size, inner) => {
		const image = await sharp(buf, { raw })
			.extract({ left: 110, top: 90, width: 316, height: 321 })
			.resize(inner, inner, {
				fit: 'contain',
				background: { r: 0, g: 0, b: 0, alpha: 0 },
			}).png().toBuffer()
		const offset = Math.floor((size - inner) / 2)
		return sharp({
			create: {
				width: size, height: size, channels: 4,
				background: { r: 0, g: 0, b: 0, alpha: 0 },
			},
		}).composite([{ input: image, left: offset, top: offset }]).png()
	}

	await (await layer(fg, 1024, 680))
		.flatten({ background: '#0a7a5c' })
		.removeAlpha().png().toFile(dest('icon.png'))
	await (await layer(fg, 1024, 560)).toFile(dest('android-icon-foreground.png'))
	await (await layer(mono, 1024, 560)).toFile(dest('android-icon-monochrome.png'))
	await (await layer(fg, 1024, 800)).toFile(dest('splash-icon.png'))
	await (await layer(mono, 96, 88)).toFile(dest('notification-icon.png'))
	await sharp(source).resize(48, 48).png()
		.toFile(dest('favicon.png'))
	await sharp(source).png().toFile(dest('logo.png'))
}
main().catch((err) => {
	console.error(err)
	process.exit(1)
})
