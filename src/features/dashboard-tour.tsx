import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../auth/app-context'
import { useText } from '../i18n/use-text'
import { Row } from '../ui/forms'
import { AppText, Button, Dialog } from '../ui/primitives'

const TOUR_KEY = 'dashboard-tour-seen'

/** Shows a dismissible introduction once per account on this device. */
export function DashboardTour () {
	const { store, navigate, view } = useApp()
	const tr = useText()
	const [isVisible, setIsVisible] = useState(false)
	const [step, setStep] = useState(0)
	const hasWallet = view.records.BankAccount.length > 0

	useEffect(() => {
		let isActive = true
		setIsVisible(false)
		setStep(0)
		if (store && hasWallet) {
			void store.getCache<boolean>(TOUR_KEY).then((seen) => {
				if (isActive && !seen) setIsVisible(true)
			}).catch((err: unknown) => {
				console.warn(
					'Could not load dashboard tour',
					err instanceof Error ? err.name : 'UnknownError',
				)
			})
		}
		return () => {
			isActive = false
		}
	}, [store, hasWallet])

	const handleClose = useCallback(() => {
		setIsVisible(false)
		if (store) {
			void store.setCache(TOUR_KEY, true).catch((err: unknown) => {
				console.warn(
					'Could not save dashboard tour',
					err instanceof Error ? err.name : 'UnknownError',
				)
			})
		}
	}, [store])

	const handleNext = useCallback(() => {
		if (step >= 3) handleClose()
		else setStep(step + 1)
	}, [step, handleClose])

	const handleAdd = useCallback(() => {
		handleClose()
		navigate('transaction', { type: 'EXPENSE' })
	}, [handleClose, navigate])

	const steps = [
		{
			title: tr('Welcome to Masareefi', 'أهلاً بك في مصاريفي'),
			body: tr(
				'In a few steps you’ll see the best places to track spending clearly.',
				'خلال ثوانٍ ستتعرّف على أهم الأماكن لتتبع مصاريفك بوضوح.',
			),
		},
		{
			title: tr('Log your first expense', 'سجّل أول مصروف'),
			body: tr(
				'Add an expense from Home or Transactions. You can attach a receipt and keep recording while offline.',
				'أضف مصروفًا من الرئيسية أو العمليات. يمكنك إرفاق إيصال ومتابعة التسجيل دون اتصال.',
			),
		},
		{
			title: tr('See where money goes', 'افهم أين يذهب مالك'),
			body: tr(
				'Reports show charts, comparisons, and your monthly summary.',
				'تعرض التقارير الرسوم والمقارنات والملخص الشهري.',
			),
		},
		{
			title: tr('Share a wallet when needed', 'شارك محفظة عند الحاجة'),
			body: tr(
				'Invite household members with roles and see who spent what.',
				'ادعُ العائلة بصلاحيات مختلفة وتتبع من صرف ماذا.',
			),
		},
	]

	return (
		<Dialog
			isVisible={isVisible}
			title={steps[step].title}
			onClose={handleClose}
		>
			<AppText isMuted>
				{tr(`Tour ${step + 1} of 4`, `جولة ${step + 1} من 4`)}
			</AppText>
			<AppText>{steps[step].body}</AppText>
			<Row>
				<Button
					label={tr('Skip tour', 'تخطّي الجولة')}
					variant="secondary"
					onPress={handleClose}
				/>
				{step === 1 ? (
					<Button
						label={tr('Add a transaction', 'أضف معاملة')}
						onPress={handleAdd}
					/>
				) : (
					<Button
						label={step === 3
							? tr('Done', 'تم')
							: tr('Next', 'التالي')}
						onPress={handleNext}
					/>
				)}
			</Row>
		</Dialog>
	)
}
