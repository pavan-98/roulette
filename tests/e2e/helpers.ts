import { expect, type Browser, type Page } from '@playwright/test';
import WebSocket from 'ws';
import type { RoomSnapshot, ServerMessage } from '../../shared/protocol';
import { PROTOCOL_VERSION } from '../../shared/protocol';

export const BASE = 'http://localhost:8790';

export async function newPhone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  return ctx.newPage();
}

export async function hostTable(page: Page, name = 'Dealer'): Promise<string> {
  await page.goto('/');
  await page.getByTestId('name').fill(name);
  await page.getByTestId('host').click();
  await page.waitForURL(/\/r\/[A-Z0-9]{6}$/);
  await expect(page.getByTestId('dealer-spin')).toBeVisible();
  return page.url().split('/r/')[1];
}

export async function joinTable(page: Page, room: string, name: string) {
  await page.goto(`/r/${room}`);
  await page.getByTestId('name').fill(name);
  await page.getByTestId('join').click();
  await expect(page.getByTestId('balance')).toBeVisible();
}

/** Tap the centre of number n on the vertical board. */
export async function tapNumber(page: Page, n: number) {
  const grid = page.locator('.numbers');
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const r = Math.floor((n - 1) / 3);
  const c = (n - 1) % 3;
  await page.mouse.click(box.x + ((c + 0.5) * box.width) / 3, box.y + ((r + 0.5) * box.height) / 12);
}

export const rupees = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, ''));

/** A raw protocol connection, used as an oracle for server state and to send hand-crafted messages. */
export class RawClient {
  ws: WebSocket;
  messages: ServerMessage[] = [];
  private ready: Promise<void>;

  constructor(room: string, hello: Record<string, unknown>) {
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/${room}`);
    this.ws.on('message', (d) => {
      const text = d.toString();
      if (text !== '{"t":"hb"}') this.messages.push(JSON.parse(text) as ServerMessage);
    });
    this.ready = new Promise((resolve) => {
      this.ws.on('open', () => {
        this.ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, ...hello }));
        resolve();
      });
    });
  }

  async open() {
    await this.ready;
    await expect.poll(() => this.messages.some((m) => m.t === 'welcome' || m.t === 'fatal')).toBe(true);
    return this;
  }

  send(msg: object) {
    this.ws.send(JSON.stringify(msg));
  }

  state(): RoomSnapshot {
    const m = [...this.messages].reverse().find((x) => x.t === 'state' || x.t === 'welcome') as
      | Extract<ServerMessage, { t: 'state' | 'welcome' }>
      | undefined;
    return m!.state;
  }

  ack(seq: number) {
    return this.messages.find((m) => m.t === 'ack' && m.seq === seq) as Extract<ServerMessage, { t: 'ack' }> | undefined;
  }

  close() {
    this.ws.close();
  }
}

export const spectate = (room: string) => new RawClient(room, { role: 'spectator' }).open();
