// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// React Email (docs/11 §3.1): an email may carry `react` instead of `html`. The SDK renders it on the
// client with `@react-email/render`, an optional peer dependency imported only when `react` is used,
// and sends `html`, plus `text` unless the caller gave one. The API never receives `react`.

import { ReactRenderError } from './errors.ts';

/**
 * A React element to render, e.g. `<InvoiceEmail number={1042} />`. Typed loosely so that the SDK needs
 * neither React nor its types; anything `@react-email/render` accepts can be passed.
 */
export type ReactEmailNode = unknown;

/** The `react` field accepted next to an email's fields. */
export interface ReactEmailField {
  /** Rendered to `html` (and `text`, unless given) before sending. Not together with `html`. */
  react?: ReactEmailNode;
}

/** The fields rendering reads and writes. */
interface RenderableEmail extends ReactEmailField {
  html?: unknown;
  text?: unknown;
}

interface Renderer {
  render(node: unknown, options?: { plainText?: boolean }): string | Promise<string>;
}

const INSTALL = 'npm install @react-email/render';

async function loadRenderer(): Promise<Renderer> {
  let module: { render?: unknown; default?: { render?: unknown } };
  try {
    // @ts-ignore -- an optional peer dependency: its types are present only when the caller installed it.
    module = await import('@react-email/render');
  } catch (cause) {
    throw new ReactRenderError(`Sending \`react\` needs the optional package @react-email/render, which could not be loaded. Install it: ${INSTALL}`, { cause });
  }
  const render = module.render ?? module.default?.render;
  if (typeof render !== 'function') {
    throw new ReactRenderError(`@react-email/render has no render function; install a current version: ${INSTALL}`);
  }
  return { render: render as Renderer['render'] };
}

const given = (value: unknown) => value !== undefined && value !== null;

/** Refuses `react` together with `html`, before anything is loaded or sent. */
function check(email: RenderableEmail, where: string): void {
  if (given(email.react) && given(email.html)) {
    throw new ReactRenderError(`${where}: pass either \`react\` or \`html\`, not both.`);
  }
}

async function renderOne<T extends RenderableEmail>(email: T, renderer: Renderer): Promise<Omit<T, 'react'>> {
  const { react, ...rest } = email;
  if (!given(react)) return rest;
  try {
    const html = await renderer.render(react);
    const text = given(rest.text) ? rest.text : await renderer.render(react, { plainText: true });
    return { ...rest, html, text };
  } catch (cause) {
    throw new ReactRenderError('The `react` email could not be rendered.', { cause });
  }
}

/**
 * Renders the `react` field of each email (an email without one is returned without it). Throws
 * ReactRenderError for `react` with `html`, a missing package or a component that throws.
 */
export async function renderEmails<T extends RenderableEmail>(emails: readonly T[], where: string): Promise<Omit<T, 'react'>[]> {
  for (const email of emails) check(email, where);
  if (!emails.some((email) => given(email.react))) return emails.map(({ react: _react, ...rest }) => rest);
  const renderer = await loadRenderer();
  return Promise.all(emails.map((email) => renderOne(email, renderer)));
}
