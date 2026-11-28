import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { RawClient, hostTable, joinTable, newPhone, rupees, spectate, tapNumber } from './helpers';

test('dealer funds two players, they bet, the spin settles identically everywhere', async ({ browser }) => {
  const dealer = await newPhone(browser);
  const room = await hostTable(dealer, 'Host');
  const ravi = await newPhone(browser);
  const asha = await newPhone(browser);
  await joinTable(ravi, room, 'Ravi');
  await joinTable(asha, room, 'Asha');
  const oracle = await spectate(room);

  // players start with nothing
  await expect(ravi.getByTestId('balance')).toHaveText('₹0');

  await dealer.getByRole('tab', { name: /Players/ }).click();
  await dealer.getByTestId('player-Ravi').getByRole('button', { name: '+₹1,000' }).click();
  await dealer.getByTestId('player-Asha').getByRole('button', { name: '+₹500' }).click();
  await expect(ravi.getByTestId('balance')).toHaveText('₹1,000');
  await expect(asha.getByTestId('balance')).toHaveText('₹500');

  // Ravi: ₹100 on 17 twice and ₹100 on red; Asha: ₹100 on black
  await tapNumber(ravi, 17);
  await tapNumber(ravi, 17);
  await ravi.getByRole('button', { name: 'Red', exact: true }).click();
  await asha.getByRole('button', { name: 'Black', exact: true }).click();
  await expect(ravi.getByTestId('balance')).toHaveText('₹700');
  await expect.poll(() => oracle.state().bets.length).toBe(4);

  await dealer.getByTestId('dealer-spin').click();
  await expect.poll(() => oracle.state().round.phase, { timeout: 15_000 }).toBe('result');

  const s = oracle.state();
  const n = s.history[0].number;
  const red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n);
  // house rules: straight returns 3x, even money 2x
  const raviExpected = 700 + (n === 17 ? 600 : 0) + (red ? 200 : 0);
  const ashaExpected = 400 + (!red && n !== 0 ? 200 : 0);
  expect(s.players.find((p) => p.name === 'Ravi')!.balance).toBe(raviExpected);
  expect(s.players.find((p) => p.name === 'Asha')!.balance).toBe(ashaExpected);
  await expect(ravi.getByTestId('balance')).toHaveText(`₹${raviExpected.toLocaleString('en-IN')}`);
  await expect(asha.getByTestId('balance')).toHaveText(`₹${ashaExpected.toLocaleString('en-IN')}`);
  expect(s.houseNet).toBe(1500 - raviExpected - ashaExpected);
  await expect(dealer.getByTestId('house-net')).toContainText(String(Math.abs(s.houseNet)));
  // every screen shows the same winning number
  await expect(ravi.locator('.banner-result .result-num')).toHaveText(String(n));
  await expect(dealer.locator('.banner-result .result-num')).toHaveText(String(n));
  oracle.close();
});

test('a player who reloads keeps their seat, balance and bets', async ({ browser }) => {
  const dealer = await newPhone(browser);
  const room = await hostTable(dealer);
  const p = await newPhone(browser);
  await joinTable(p, room, 'Kiran');
  await dealer.getByRole('tab', { name: /Players/ }).click();
  await dealer.getByTestId('player-Kiran').getByRole('button', { name: '+₹500' }).click();
  await expect(p.getByTestId('balance')).toHaveText('₹500');
  await tapNumber(p, 5);
  await expect(p.getByTestId('balance')).toHaveText('₹400');

  await p.reload();
  await expect(p.getByTestId('balance')).toHaveText('₹400');
  await expect(p.locator('.chip-anchor .chip')).toHaveText('100');
  const oracle = await spectate(room);
  expect(oracle.state().players).toHaveLength(1);
  oracle.close();
});

test('the server rejects forged bets and bets after the wheel starts', async ({ browser }) => {
  const dealer = await newPhone(browser);
  const room = await hostTable(dealer);
  const token = randomBytes(16).toString('hex');
  const cheat = await new RawClient(room, { role: 'player', name: 'Mallory', token }).open();
  const oracle = await spectate(room);

  await dealer.getByRole('tab', { name: /Players/ }).click();
  await dealer.getByTestId('player-Mallory').getByRole('button', { name: '+₹100' }).click();
  await expect.poll(() => oracle.state().players[0]?.balance).toBe(100);

  // old-protocol trick: tiny stake, huge "bet.amount"
  cheat.send({ t: 'bet', seq: 1, bet: { type: 'red', amount: 1_000_000 }, amount: 10 });
  // negative stake to mint money
  cheat.send({ t: 'bet', seq: 2, bet: { type: 'red' }, amount: -5000 });
  // more than the balance
  cheat.send({ t: 'bet', seq: 3, bet: { type: 'black' }, amount: 500 });
  // dealer-only command from a player
  cheat.send({ t: 'adjust', seq: 4, playerId: oracle.state().players[0].id, amount: 99999 });
  await expect.poll(() => cheat.ack(4)).toBeTruthy();
  expect(cheat.ack(1)?.ok).toBe(true);
  expect(cheat.ack(2)?.ok).toBe(false);
  expect(cheat.ack(3)?.ok).toBe(false);
  expect(cheat.ack(4)?.ok).toBe(false);
  await expect.poll(() => oracle.state().bets.map((b) => b.amount)).toEqual([10]);
  expect(oracle.state().players[0].balance).toBe(90);

  await dealer.getByTestId('dealer-spin').click();
  await expect.poll(() => oracle.state().round.phase).toBe('spinning');
  cheat.send({ t: 'bet', seq: 5, bet: { type: 'red' }, amount: 10 });
  await expect.poll(() => cheat.ack(5)).toBeTruthy();
  expect(cheat.ack(5)).toMatchObject({ ok: false, error: 'No more bets' });

  // names cannot inject markup into other screens
  const evil = await new RawClient(room, { role: 'player', name: '<img src=x onerror=alert(1)>', token: randomBytes(16).toString('hex') }).open();
  await dealer.getByRole('tab', { name: /Players/ }).click();
  await expect(dealer.locator('img[src="x"]')).toHaveCount(0);
  cheat.close();
  evil.close();
  oracle.close();
});

test('solo play spins locally and survives a reload', async ({ browser }) => {
  const page = await newPhone(browser);
  await page.goto('/');
  await page.getByTestId('name').fill('Solo');
  await page.getByTestId('solo').click();
  await expect(page.getByTestId('balance')).toHaveText('₹1,000');
  await page.getByRole('button', { name: 'Black', exact: true }).click();
  await expect(page.getByTestId('balance')).toHaveText('₹900');
  await page.getByRole('button', { name: 'Spin' }).click();
  await expect(page.locator('.banner-result')).toBeVisible({ timeout: 15_000 });
  const after = rupees(await page.getByTestId('balance').textContent());
  expect([900, 1100]).toContain(after);
  await page.reload();
  await expect(page.getByTestId('balance')).toHaveText(`₹${after.toLocaleString('en-IN')}`);
  await expect(page.locator('.results-strip .ball')).toHaveCount(1);
});

test('kicked players cannot come back; ended games show the summary', async ({ browser }) => {
  const dealer = await newPhone(browser);
  const room = await hostTable(dealer);
  const p = await newPhone(browser);
  await joinTable(p, room, 'Zed');
  await dealer.getByRole('tab', { name: /Players/ }).click();
  await dealer.getByTestId('player-Zed').getByRole('button', { name: 'Manage' }).click();
  await dealer.getByRole('button', { name: 'Remove from table…' }).click();
  await dealer.getByRole('button', { name: 'Remove player' }).click();
  await expect(p.getByText('The dealer removed you from this table.')).toBeVisible();
  await p.goto(`/r/${room}`);
  await expect(p.getByText('The dealer removed you from this table.')).toBeVisible();

  const q = await newPhone(browser);
  await joinTable(q, room, 'Yara');
  await dealer.getByRole('tab', { name: /Settings/ }).click();
  await dealer.getByRole('button', { name: 'End game…' }).click();
  await dealer.getByRole('button', { name: 'End game', exact: true }).click();
  await expect(q.getByRole('dialog', { name: 'Game over' })).toBeVisible();
  await expect(q.getByRole('dialog', { name: 'Game over' })).toContainText('Yara');
});
