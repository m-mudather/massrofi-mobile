import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { AccessibilityInfo, Keyboard, Platform, View, type ScrollView, type TextInput } from 'react-native'

export const ScrollContext = createContext<{
	scroll: RefObject<React.ComponentRef<typeof ScrollView> | null>
	content: RefObject<React.ComponentRef<typeof View> | null>
} | null>(null)

// A new request represents a failed submission, even when the message hasn't changed.
export function useValidationFocus (
	request?: object,
	input?: RefObject<React.ComponentRef<typeof TextInput> | React.ComponentRef<typeof View> | null>,
	isText = false,
) {
	const screen = useContext(ScrollContext)
	const anchor = useRef<React.ComponentRef<typeof View>>(null)
	useEffect(() => {
		if (!request) return
		let cancelled = false
		const reveal = () => {
			const content = screen?.content.current
			if (!content || !anchor.current) return
			anchor.current.measureLayout(content, (_, y) => {
				if (!cancelled) screen.scroll.current?.scrollTo({ y: Math.max(0, y - 20), animated: true })
			})
		}
		const frame = requestAnimationFrame(() => {
			const target = input?.current || anchor.current
			if (!target) return
			target.focus()
			if (!isText && Platform.OS !== 'web') {
				Keyboard.dismiss()
				AccessibilityInfo.sendAccessibilityEvent(target, 'focus')
			}
			reveal()
		})
		// The keyboard resizes the viewport after focus, especially near the last row.
		const listener = isText ? Keyboard.addListener('keyboardDidShow', () => {
			const target = input?.current
			if (target && 'isFocused' in target && target.isFocused()) reveal()
		}) : undefined
		const timeout = setTimeout(() => listener?.remove(), 1000)
		return () => {
			cancelled = true
			cancelAnimationFrame(frame)
			clearTimeout(timeout)
			listener?.remove()
		}
	}, [request, screen, input, isText])
	return anchor
}

export function ValidationGroup ({ request, children }: { request?: object; children: ReactNode }) {
	const anchor = useValidationFocus(request)
	return (
		<View ref={anchor} collapsable={false} focusable tabIndex={0} style={{ gap: 6 }}>
			{children}
		</View>
	)
}
