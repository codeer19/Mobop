import { expect, test } from '@playwright/test';
import { assemble, closeAll, newPhones, placeAll, readyAndStart } from './support/phone.js';

test('a 5th phone is told "That room is full." (R2.3)', async ({ browser }) => {
  const { phones, code } = await assemble(browser, 4);
  const [fifth] = await newPhones(browser, 1);
  try {
    await fifth!.startJoinByTyping(code);
    await expect(fifth!.tid('toast').filter({ hasText: 'That room is full.' })).toBeVisible();
    await fifth!.shot('edge-room-full');
    await expect(fifth!.tid('screen-lobby')).toHaveCount(0);
    // The four seated players are untouched.
    for (const p of phones) await expect(p.tid('lobby-count')).toHaveText(/^4 \/ 4/);
  } finally {
    await closeAll([...phones, fifth!]);
  }
});

test('a wrong room code is told "No room with that code."', async ({ browser }) => {
  const [p] = await newPhones(browser, 1);
  try {
    await p!.startJoinByTyping('ZZZZ');
    await expect(p!.tid('toast').filter({ hasText: 'No room with that code.' })).toBeVisible();
    await p!.shot('edge-wrong-code');
    await expect(p!.tid('screen-lobby')).toHaveCount(0);
  } finally {
    await closeAll([p!]);
  }
});

test('code entry: JOIN is disabled until 4 valid letters; I, L, O and digits are dropped', async ({ browser }) => {
  const [p] = await newPhones(browser, 1);
  try {
    await p!.goto('/');
    await p!.tid('btn-play').click();
    await p!.tid('code-input').fill('AB');
    await expect(p!.tid('btn-join')).toBeDisabled();
    await p!.tid('code-input').fill('ILO1');
    await expect(p!.tid('code-input')).toHaveValue('');
    await p!.tid('code-input').fill('kzxq9');
    await expect(p!.tid('code-input')).toHaveValue('KZXQ');
    await expect(p!.tid('btn-join')).toBeEnabled();
  } finally {
    await closeAll([p!]);
  }
});

test('name prompt: LET\'S GO is disabled for an empty name', async ({ browser }) => {
  const [p] = await newPhones(browser, 1);
  try {
    await p!.goto('/');
    await p!.tid('btn-play').click();
    await p!.tid('btn-create').click();
    await expect(p!.tid('btn-name-ok')).toBeDisabled();
    await p!.tid('name-input').fill('   ');
    await expect(p!.tid('btn-name-ok')).toBeDisabled();
    await p!.tid('name-input').fill('A'.repeat(30));
    await expect(p!.tid('name-input')).toHaveValue('A'.repeat(16));
  } finally {
    await closeAll([p!]);
  }
});

test('START is disabled until everyone is ready and a second player is in; the non-host never has START (R2.4)', async ({ browser }) => {
  const { phones } = await assemble(browser, 2);
  try {
    const [host, guest] = phones as [(typeof phones)[0], (typeof phones)[0]];
    // Alone-ish: host ready, guest not ready -> START (host) is disabled.
    await host.tid('btn-ready').click();
    await expect(host.tid('btn-start')).toBeVisible();
    await expect(host.tid('btn-start')).toBeDisabled();
    await expect(host.tid('lobby-hint')).toContainText('Waiting for Leo to get ready');
    await host.shot('edge-start-disabled');
    // The guest never sees START, before or after readying.
    await expect(guest.tid('btn-start')).toHaveCount(0);
    await guest.tid('btn-ready').click();
    await expect(guest.tid('btn-start')).toHaveCount(0);
    await expect(guest.tid('btn-unready')).toBeVisible();
    await expect(host.tid('btn-start')).toBeEnabled();
    await guest.shot('edge-guest-ready');
    // Un-ready disables START again.
    await guest.tid('btn-unready').click();
    await expect(host.tid('btn-start')).toBeDisabled();
  } finally {
    await closeAll(phones);
  }
});

test('a host alone in the room cannot start', async ({ browser }) => {
  const [host] = await newPhones(browser, 1);
  try {
    await host!.createRoom();
    await host!.tid('btn-ready').click();
    await expect(host!.tid('btn-start')).toBeDisabled();
    await expect(host!.tid('lobby-hint')).toContainText('Waiting for a friend');
    await host!.shot('edge-host-alone');
  } finally {
    await closeAll([host!]);
  }
});

test('joining a room whose match is running is refused ("already playing")', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones, code } = await assemble(browser, 2);
  const [late] = await newPhones(browser, 1);
  try {
    await readyAndStart(phones);
    await placeAll(phones);
    await late!.startJoinByTyping(code);
    await expect(late!.tid('toast').filter({ hasText: 'That room is already playing.' })).toBeVisible();
  } finally {
    await closeAll([...phones, late!]);
  }
});
