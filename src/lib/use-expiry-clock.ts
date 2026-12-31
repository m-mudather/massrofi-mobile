import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

/** Refresh time-sensitive labels while the screen is open and on resume. */
export function useExpiryClock () {
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		const tick = () => setNow(Date.now())
		const timer = setInterval(tick, 30000)
		const listener = AppState.addEventListener('change', state => {
			if (state === 'active') tick()
		})
		return () => {
			clearInterval(timer)
			listener.remove()
		}
	}, [])
	return now
}
