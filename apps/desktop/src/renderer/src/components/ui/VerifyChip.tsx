export const VERIFY_CHIP_CLASS = 'pc-verify-chip';

/** Dark monospace chip of a verify command */
export default function VerifyChip({ command }: { command: string }) {
  return (
    <code className={VERIFY_CHIP_CLASS} data-testid="verify-chip">
      {command}
    </code>
  );
}
