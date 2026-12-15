import { isAllowed } from '@bunyan/validation';

const modes = ['development', 'test', 'production'] as const;

// Project only explicitly allowed settings. Never serialize or log the source.
export function readConfig(env: Readonly<NodeJS.ProcessEnv>) {
  const mode = env.BUNYAN_ENV ?? 'production';
  if (!isAllowed(mode, modes)) throw new Error('Invalid BUNYAN_ENV');
  // No browser-visible application settings are approved at this stage.
  if (Object.keys(env).some(key => /^(NEXT_PUBLIC_|VITE_|PUBLIC_)BUNYAN_/i.test(key))) {
    throw new Error('Public BUNYAN settings are not allowed');
  }
  return Object.freeze({ mode });
}
