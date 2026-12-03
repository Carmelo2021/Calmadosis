import { useState } from 'react';
import patientAvatarImg from '../assets/images/avatar_patient_elena_1795939117522.jpg';

const PATIENT_AVATAR_URL = patientAvatarImg;

interface PatientAvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'h-9 w-9 text-xs',
  md: 'h-12 w-12 text-sm',
  lg: 'h-14 w-14 text-base',
};

export function PatientAvatar({ name, size = 'md' }: PatientAvatarProps) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim().charAt(0) || 'E').toUpperCase();

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 font-display font-semibold text-teal-800`}
        aria-hidden="true"
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={PATIENT_AVATAR_URL}
      alt={`Foto de ${name}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full border border-slate-200 object-cover`}
    />
  );
}
