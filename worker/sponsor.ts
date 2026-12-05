const hex = (name: string, value: string | undefined): `0x${string}` | undefined => {
  if (value === undefined) return undefined;
  if (!/^0x[0-9a-fA-F]+$/.test(value)) throw new Error(`${name} is not a 0x-prefixed hex string`);
  return value as `0x${string}`;
};

export const sponsor = (env: { TEMPO_SPONSOR_KEY?: string; TEMPO_SPONSOR_ACCOUNT?: string }) => {
  const key = hex("TEMPO_SPONSOR_KEY", env.TEMPO_SPONSOR_KEY);
  return key && {
    key,
    account: hex("TEMPO_SPONSOR_ACCOUNT", env.TEMPO_SPONSOR_ACCOUNT),
    allowance: { budget: "0.05", calls: 10, windowMs: 3_600_000 },
    deposit: { opening: "0.01", topUp: "0.01", maximum: "0.05" },
  };
};
