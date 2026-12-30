import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { withExternalActivity } from './external-activity'

/** Selects or captures an image and returns a compressed JPEG data URL. */
export async function pickImage (
	source: 'camera' | 'library' = 'library',
	maxLength = 900000,
): Promise<string | null> {
	if (source === 'camera') {
		const permission = await ImagePicker.requestCameraPermissionsAsync()
		if (!permission.granted) {
			throw new Error('Camera permission denied')
		}
	}
	const options: ImagePicker.ImagePickerOptions = {
		mediaTypes: ['images'],
		quality: 1,
		base64: false,
	}
	const result = await withExternalActivity(() => source === 'camera'
		? ImagePicker.launchCameraAsync(options)
		: ImagePicker.launchImageLibraryAsync(options))
	if (result.canceled || !result.assets[0]) return null
	const asset = result.assets[0]
	for (const [width, compress] of [[1400, 0.75], [1000, 0.6], [700, 0.45]]) {
		const context = ImageManipulator.manipulate(asset.uri)
		if (asset.width > width) context.resize({ width })
		const rendered = await context.renderAsync()
		const saved = await rendered.saveAsync({
			format: SaveFormat.JPEG,
			compress,
			base64: true,
		})
		if (saved.base64) {
			const data = `data:image/jpeg;base64,${saved.base64}`
			if (data.length <= maxLength) return data
		}
	}
	throw new Error('Image is too large')
}
