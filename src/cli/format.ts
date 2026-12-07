/**
 * Human-readable terminal output for the CLI.
 *
 * Kept separate from the data layer so that `--json` output is always exactly the
 * structured object, and the pretty output is a pure presentation concern.
 * All text is written for a UTF-8 terminal so Slovenian diacritics render
 * correctly (č, š, ž, đ).
 */

import type { Category, FilterDefinition, ListingDetail, ListingPage, ListingSummary, SellerProfile } from '../types/index.js';
import { SORT_LABELS } from '../core/url.js';

const supportsColor =
  process.env.NO_COLOR === undefined &&
  process.env.TERM !== 'dumb' &&
  process.stdout.isTTY === true;

const wrap = (open: string, close: string) => (text: string) =>
  supportsColor ? `\u001b[${open}m${text}\u001b[${close}m` : text;

export const bold = wrap('1', '22');
export const dim = wrap('2', '22');
export const cyan = wrap('36', '39');
export const green = wrap('32', '39');
export const yellow = wrap('33', '39');
export const red = wrap('31', '39');

/** Visible width, good enough for our fixed-width columns. */
const width = (s: string): number => s.length;

export function pad(s: string, n: number): string {
  return s + ' '.repeat(Math.max(0, n - width(s)));
}

function truncate(s: string, n: number): string {
  if (width(s) <= n) return s;
  return `${s.slice(0, Math.max(0, n - 1))}…`;
}

export function formatListingTable(listings: ListingSummary[]): string {
  if (listings.length === 0) return dim('(no listings)');

  const titleWidth = 52;
  const lines: string[] = [];

  for (const l of listings) {
    const price = l.price.formatted || (l.price.isPriceOnRequest ? 'Cena po dogovoru' : '-');
    const badge = l.isPromoted ? yellow(' ★') : '';
    const loc = l.location ? dim(truncate(l.location, 26)) : dim('-');
    const cond = l.condition ?? '';

    lines.push(
      `${bold(cyan(`#${l.id}`))}  ${pad(truncate(l.title, titleWidth), titleWidth)}  ` +
        `${bold(green(price))}${badge}  ${loc}${cond ? dim('  ·  ' + cond) : ''}`,
    );
    lines.push(dim(`      ${l.url}`));
  }

  return lines.join('\n');
}

export function formatPageSummary(page: ListingPage, elapsedMs?: number): string {
  const parts = [
    `${bold(String(page.totalCount))} result${page.totalCount === 1 ? '' : 's'}`,
    `page ${page.page}/${page.totalPages || 1}`,
    `${page.listings.length} shown`,
  ];
  if (page.promotedCount > 0) parts.push(`${page.promotedCount} promoted`);
  if (elapsedMs !== undefined) parts.push(dim(`${elapsedMs}ms`));
  return dim(parts.join('  ·  '));
}

export function formatCategoryTree(categories: Category[], indent = 0): string {
  const lines: string[] = [];
  for (const c of categories) {
    const count = c.listingsCountFormatted ? dim(` (${c.listingsCountFormatted})`) : '';
    const slug = dim(c.url);
    lines.push(`${'  '.repeat(indent)}${bold(c.title)}${count}  ${slug}`);
    if (c.subcategories && c.subcategories.length > 0) {
      lines.push(formatCategoryTree(c.subcategories, indent + 1));
    }
  }
  return lines.join('\n');
}

export function formatFilters(filters: FilterDefinition[]): string {
  if (filters.length === 0) return dim('(no filters advertised)');
  const lines: string[] = [];
  for (const f of filters) {
    const params = f.parameterNames.length > 0 ? cyan(f.parameterNames.join(', ')) : dim('-');
    lines.push(`${bold(f.id)}  ${dim(`[${f.type}]`)}`);
    lines.push(`  ${dim('params:')} ${params}`);
    if (f.label) lines.push(`  ${dim('label:')}  ${f.label}`);
    if (f.choices.length > 0) {
      const shown = f.choices.slice(0, 12).map((c) => `${c.label} (${c.id})`).join(', ');
      const more = f.choices.length > 12 ? dim(` … +${f.choices.length - 12} more`) : '';
      lines.push(`  ${dim('values:')} ${shown}${more}`);
    } else if (f.hasDynamicChoices) {
      lines.push(`  ${dim('values:')} ${yellow('loaded dynamically by the site (not inlined)')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function formatSortOptions(sort: { id: string; label: string }[]): string {
  if (sort.length === 0) return dim('(none advertised)');
  return sort.map((s) => `${bold(s.id.padEnd(10))} ${s.label}`).join('\n');
}

export function formatListingDetail(d: ListingDetail): string {
  const out: string[] = [];
  out.push(bold(d.title));
  out.push(dim(`#${d.id}  ${d.state ?? 'unknown state'}  ${d.url}`));
  out.push('');

  out.push(`${bold('Price:')}   ${d.price ? bold(green(d.price.formatted || 'unknown')) : 'unknown'}`);
  if (d.price?.amount != null) out.push(`${bold('Amount:')}  ${d.price.amount} ${d.price.currency}`);
  if (d.source === 'html') out.push(dim('Partial data from server-rendered HTML; collections may be incomplete.'));
  if (d.condition) out.push(`${bold('Condition:')} ${d.condition}`);
  if (d.location) out.push(`${bold('Location:')} ${d.location}`);
  if (d.createdAtFormatted ?? d.createdAt) {
    out.push(`${bold('Listed:')}   ${d.createdAtFormatted ?? d.createdAt}`);
  }
  if (d.expiresAt) out.push(`${bold('Expires:')}  ${d.expiresAt.slice(0, 10)}`);
  if (d.viewCount !== null) out.push(`${bold('Views:')}    ${d.viewCount}`);
  if (d.isPromoted) out.push(`${yellow('Promoted listing')}`);

  if (d.seller) {
    out.push('');
    out.push(`${bold('Seller:')}   ${d.seller.profileName ?? d.seller.username ?? d.seller.id ?? 'unknown'}`);
    out.push(`  ${dim('type:')}     ${d.seller.kind}${d.seller.isPhoneVerified ? ' · phone verified' : ''}`);
    if (d.seller.averageRatingAsSeller) {
      out.push(`  ${dim('rating:')}   ${d.seller.averageRatingAsSeller} (${d.seller.numberOfReviewsAsSeller ?? 0} reviews)`);
    }
    if (d.seller.profileUrl) out.push(`  ${dim('profile:')}  ${d.seller.profileUrl}`);
  }

  if (d.breadcrumbs.length > 0) {
    out.push('');
    out.push(`${bold('Category:')}  ${d.breadcrumbs.map((b) => b.caption).join(' > ')}`);
  }

  const attrEntries = Object.entries(d.attributes);
  if (attrEntries.length > 0) {
    out.push('');
    out.push(bold('Details'));
    for (const [k, v] of attrEntries) out.push(`  ${pad(k, 22)} ${v}`);
  }

  if (d.description) {
    out.push('');
    out.push(bold('Description'));
    for (const line of d.description.split('\n')) out.push(`  ${line}`);
  }

  if (d.images.length > 0) {
    out.push('');
    out.push(bold(`Images (${d.images.length})`));
    d.images.slice(0, 10).forEach((img, i) => out.push(`  ${i + 1}. ${img.fullUrl}`));
    if (d.images.length > 10) out.push(dim(`  … +${d.images.length - 10} more`));
  }

  if (d.relatedCategories.length > 0) {
    out.push('');
    out.push(bold('Related categories'));
    for (const rc of d.relatedCategories) out.push(`  ${rc.title}  ${dim(rc.url)}`);
  }

  if (d.relatedListings.length > 0) {
    out.push('');
    out.push(bold('Related listings'));
    for (const rl of d.relatedListings) {
      out.push(`  #${rl.id} ${truncate(rl.title, 50)}  ${rl.price.formatted}`);
    }
  }

  return out.join('\n');
}

export function formatSeller(s: SellerProfile): string {
  const out: string[] = [];
  const kindLabel = s.isStore ? 'Store' : 'Private seller';
  out.push(bold(s.name ?? s.slug));
  out.push(dim(`${kindLabel}  ${s.url}`));
  if (s.location) out.push(`${bold('Location:')} ${s.location}`);
  if (s.memberSince) out.push(`${bold('Member since:')} ${s.memberSince}`);
  if (s.isPhoneVerified) out.push(green('Phone verified'));
  if (s.description) {
    out.push('');
    out.push(truncate(s.description, 200));
  }
  out.push('');
  out.push(`${bold('Listings:')} ${s.listingsCount ?? s.listings.length}`);
  out.push('');
  out.push(formatListingTable(s.listings));
  return out.join('\n');
}

export function formatSortLabel(sort: string): string {
  return SORT_LABELS[sort as keyof typeof SORT_LABELS] ?? sort;
}