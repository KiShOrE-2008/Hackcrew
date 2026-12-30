import { z } from 'zod';

// The passwords guessed first, compared without case, spaces or punctuation
const COMMON = new Set(
  (
    '12345678 123456789 1234567890 87654321 11111111 00000000 123123123 1q2w3e4r 1qaz2wsx password password1 password12 password123 ' +
    'passw0rd p4ssw0rd p4ssword qwerty12 qwerty123 qwertyui qwertyuiop asdfghjk asdfghjkl zxcvbnm1 iloveyou iloveyou1 sunshine sunshine1 ' +
    'princess princess1 football baseball superman trustno1 welcome1 welcome123 admin123 administrator letmein1 changeme abcd1234 abc12345 ' +
    'abcdefgh aaaaaaaa hackcrew hackcrew1 hackcrew123 hackathon hackathon1 india123 india@123'
  ).split(' ').map((p) => p.replace(/[^a-z0-9]/g, ''))
);

function isGuessable(password: string) {
  const plain = password.toLowerCase().replace(/[^a-z0-9]/g, '');
  return COMMON.has(plain) || /^(.)\1+$/.test(password);
}

/** A password being chosen, wherever it is chosen. Signing in never applies these rules */
export const newPasswordSchema = (tooShort: string) =>
  z.string().min(8, tooShort).max(200).refine((p) => !isGuessable(p), 'That password is too easy to guess. Try a few unrelated words.');
