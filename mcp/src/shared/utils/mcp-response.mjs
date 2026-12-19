import { toBaseError } from '../errors/base-error.mjs';

export const textResult = (obj) => ({
  content: [
    {
      type: 'text',
      text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2),
    },
  ],
});

export const errorResult = (err, prefix = '') => {
  const baseErr = toBaseError(err, prefix);
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(baseErr.toJSON(), null, 2),
      },
    ],
  };
};
