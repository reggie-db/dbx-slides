// Shared progress reporting for release scripts. Keep machine-readable results on stdout.
export async function releaseStep<T>(label: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  const elapsed = () => `${((performance.now() - started) / 1_000).toFixed(1)}s`;
  console.error(`[release] Starting: ${label}`);
  const timer = setInterval(() => {
    console.error(`[release] Still running: ${label} (${elapsed()} elapsed)`);
  }, 15_000);
  timer.unref();
  try {
    const result = await work();
    console.error(`[release] Done: ${label} (${elapsed()})`);
    return result;
  } catch (error) {
    console.error(`[release] Failed: ${label} (${elapsed()})`);
    throw error;
  } finally {
    clearInterval(timer);
  }
}

export async function runReleaseCommand(
  label: string,
  command: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; capture?: boolean } = {},
): Promise<string> {
  return releaseStep(label, async () => {
    console.error(`$ ${command.join(' ')}`);
    const child = Bun.spawn(command, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdout: options.capture ? 'pipe' : 'inherit',
      stderr: 'inherit',
    });
    const [code, output] = await Promise.all([
      child.exited,
      options.capture ? new Response(child.stdout).text() : Promise.resolve(''),
    ]);
    if (code !== 0) {
      if (output.trim()) console.error(output.trim());
      throw new Error(`${label}: ${command[0]} failed (exit ${code})`);
    }
    return output.trim();
  });
}
