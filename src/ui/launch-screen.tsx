import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, Image, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { StatusBar } from 'expo-status-bar'
import { useI18n } from '../i18n/i18n-context'
import { AppText } from './primitives'
import { fonts } from './theme'

/** Let session restoration run underneath the launch artwork. Never delay startup with a timer. */
export function LaunchScreen ({ ready, children }: { ready: boolean; children: ReactNode }) {
	const { t } = useI18n()
	const [visible, setVisible] = useState(true)
	const opacity = useRef(new Animated.Value(1)).current
	useEffect(() => {
		if (!ready) return
		let active = true
		const fade = Animated.timing(opacity, { toValue: 0, duration: 480, useNativeDriver: true })
		void AccessibilityInfo.isReduceMotionEnabled().catch(() => true).then(reduced => {
			if (!active) return
			if (reduced) setVisible(false)
			else fade.start(({ finished }) => { if (finished && active) setVisible(false) })
		})
		return () => { active = false; fade.stop() }
	}, [ready, opacity])

	return (
		<View style={{ flex: 1 }}>
			{children}
			{visible && (
				<Animated.View style={[StyleSheet.absoluteFill, { opacity }]} accessibilityViewIsModal>
					<StatusBar style="light" />
					<LinearGradient colors={['#073D39', '#062D30', '#081D26']} style={styles.stage}>
						{[240, 370, 520, 700].map(size => (
							<View key={size} style={[styles.orbit, { width: size, height: size, borderRadius: size }]} />
						))}
						<Image source={require('../../assets/logo.png')} style={styles.mark} />
						<AppText isCentered style={styles.name}>{t('appName')}</AppText>
						<AppText isCentered style={{ color: '#BBE5DC' }}>{t('tagline')}</AppText>
					</LinearGradient>
				</Animated.View>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	stage: { flex: 1, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
	orbit: { position: 'absolute', borderWidth: 1, borderColor: '#83E6C71C' },
	mark: { width: 96, height: 96, borderRadius: 25, marginBottom: 12 },
	name: { fontFamily: fonts.bold, fontSize: 36, lineHeight: 58, color: 'white' },
})
