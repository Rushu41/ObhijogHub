import { useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  showLabel: string
  hideLabel: string
}

export default function PasswordInput({ showLabel, hideLabel, ...props }: Props) {
  const [visible, setVisible] = useState(false)
  return <div className="password-field">
    <input {...props} type={visible ? 'text' : 'password'} />
    <button type="button" className="password-toggle" aria-label={visible ? hideLabel : showLabel} aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible ? hideLabel : showLabel}</button>
  </div>
}
