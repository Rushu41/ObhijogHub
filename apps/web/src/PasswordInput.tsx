import { forwardRef, useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  showLabel: string
  hideLabel: string
}

const PasswordInput = forwardRef<HTMLInputElement, Props>(function PasswordInput(
  { showLabel, hideLabel, ...props }, ref
) {
  const [visible, setVisible] = useState(false)
  return <div className="password-field">
    <input {...props} ref={ref} type={visible ? 'text' : 'password'} />
    <button type="button" className="password-toggle" aria-label={visible ? hideLabel : showLabel} aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible ? hideLabel : showLabel}</button>
  </div>
})

export default PasswordInput
