/** Build child process env: inherit host env but drop platform secret paths (D1). */
export function buildAgentChildEnv(
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env = { ...base };
  delete env.APP_HOME;
  return env;
}