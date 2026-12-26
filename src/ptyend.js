// Ends pseudo-terminals before the app quits. node-pty reports a child's exit from a thread of its own; a report that
// arrives while Electron tears its JavaScript environment down aborts the whole process (microsoft/node-pty#904).
// So quitting has to wait until every exit was reported.
const GRACE_MS = 2500; // for a process to end by itself after the hang-up (an interactive claude, a dev server)
const GIVE_UP_MS = 1000; // after SIGKILL: quit anyway rather than hang

// Hangs up on each pty and resolves once all of them have ended.
function endPtys(procs, graceMs = GRACE_MS) {
  return Promise.all(
    procs.map(
      (proc) =>
        new Promise((resolve) => {
          const timers = [setTimeout(() => proc.kill('SIGKILL'), graceMs), setTimeout(resolve, graceMs + GIVE_UP_MS)];
          proc.onExit(() => {
            timers.forEach(clearTimeout);
            resolve();
          });
          proc.kill();
        }),
    ),
  );
}

module.exports = { endPtys };
