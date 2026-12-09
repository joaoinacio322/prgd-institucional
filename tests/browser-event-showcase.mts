import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-'));
const base = 'http://127.0.0.1:3978';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
await pools.owner.query(
  `INSERT INTO professional_profiles(person_id,full_name,phone,work_email,organization_id,sector_id)
   VALUES($1,'Pessoa de demonstração','81999991234','pessoa@aurora.example',$2,$3)`,
  [ids.pending, ids.aurora, ids.sectorA],
);
const venue = randomUUID();
const address = 'Rua de Ensaio, 20 · Bairro Exemplo · Recife - PE · 50000-000';
await pools.owner.query(
  `INSERT INTO event_venues(id,name,space,nature,status,resources,address,address_number,neighborhood,municipality,state,postal_code,created_by,updated_by,identity_key)
   VALUES($1,'Biblioteca Fictícia','Auditório','estadual','ativo','{}','Rua de Ensaio','20','Bairro Exemplo','Recife','PE','50000000',$2,$2,$3)`,
  [venue, ids.admin, 'venue-' + venue],
);
await pools.owner.query(
  'UPDATE events SET venue_id=$1,venue_address=$2,location=$3,ticket_check_in_enabled=true WHERE id=$4',
  [venue, address, 'Biblioteca Fictícia — Auditório', ids.event],
);
await pools.owner.query(
  'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
  [
    randomUUID(),
    ids.restrictedEvent,
    ids.participantA,
    ids.aurora,
    ids.sectorA,
    ids.admin,
    ids.membershipA,
    randomUUID(),
  ],
);
const internetFetch = globalThis.fetch;
let geocoderRequests = 0;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== 'nominatim.openstreetmap.org') return internetFetch(input, options);
  const query = url.searchParams.get('q') ?? '';
  if (query.endsWith('Recife, PE, Brasil')) {
    const street = query.includes('Cadastro Corrigido')
      ? 'Rua do Cadastro Corrigido'
      : 'Rua de Ensaio';
    return Response.json([
      {
        name: street,
        category: 'highway',
        lat: '-8.06',
        lon: '-34.88',
        address: { country_code: 'br', city: 'Recife', road: street },
      },
    ]);
  }
  geocoderRequests++;
  if (url.searchParams.get('namedetails') === '1') {
    if (query.startsWith('Auditório ICSAU, Rua do Cadastro Corrigido')) return Response.json([]);
    assert.equal(query, 'ICSAU, Recife, Brasil');
    return Response.json([
      {
        name: 'Instituto Comunitário de Saúde (ICSAU)',
        category: 'amenity',
        lat: '-8.07',
        lon: '-34.89',
        address: {
          country_code: 'br',
          road: 'Rua do Cadastro Corrigido',
          city: 'Recife',
          postcode: '50000-000',
        },
      },
    ]);
  }
  assert.match(url.searchParams.get('q') ?? '', /20 Rua de Ensaio.*50000-000/);
  return Response.json([
    {
      lat: '-8.06',
      lon: '-34.88',
      address: {
        country_code: 'br',
        road: 'Rua de Ensaio',
        house_number: '20',
        city: 'Recife',
        postcode: '50000-000',
      },
    },
  ]);
};

const app = await buildApp(
  readConfig({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '3978',
    APP_ORIGIN: base,
    AUTH_MODE: 'development',
    TRUST_PROXY: 'loopback',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  }),
  pools.runtime,
);
await app.listen({ host: '127.0.0.1', port: 3978 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const admin = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const visitor = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const jsErrors: string[] = [];
for (const [page, address] of [
  [admin, '192.0.2.10'],
  [visitor, '192.0.2.20'],
]) {
  await page.route(base + '/**', (route: any) =>
    route.continue({
      headers: { ...route.request().headers(), 'x-forwarded-for': address },
    }),
  );
}
const tile = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XIoAAAAASUVORK5CYII=',
  'base64',
);
await admin.route('https://tile.openstreetmap.org/**', (route: any) =>
  route.fulfill({ contentType: 'image/png', body: tile }),
);
for (const page of [admin, visitor]) {
  await page.route('https://www.openstreetmap.org/export/embed.html?*', (route: any) =>
    route.fulfill({ contentType: 'text/html', body: '<p>Mapa de teste</p>' }),
  );
  page.on('pageerror', (error: Error) => jsErrors.push(error.message));
  page.on('console', (message: { text: () => string }) => {
    if (/refused.*content security policy|violates.*content security policy/i.test(message.text()))
      jsErrors.push(message.text());
  });
}
async function login(page: typeof admin, label: string) {
  await page.getByLabel('Conta de desenvolvimento').selectOption({ label });
  await page.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
}

try {
  await admin.goto(base);
  await login(admin, 'Administração PRGD');
  const menu = admin.locator('.workspace-navigation');
  const events = menu.getByRole('button', { name: 'Eventos', exact: true });
  if ((await events.getAttribute('aria-expanded')) === 'false') await events.click();
  await menu.getByRole('button', { name: 'Agenda de eventos', exact: true }).click();
  await admin.getByRole('button', { name: 'Criar evento', exact: true }).click();
  const creating = admin.locator('.event-editor-page');
  await creating.getByRole('button', { name: /^Público/ }).click();
  await creating.locator('[name="title"]').fill('Divulgação durante o cadastro');
  await creating.locator('[name="description"]').fill('Demonstração da criação integrada.');
  await creating.getByLabel('Local cadastrado').selectOption(venue);
  const nextDay = new Date(Date.now() + 86_400_000 * 3).toISOString().slice(0, 10);
  await creating.getByLabel('Data do evento', { exact: true }).fill(nextDay);
  await creating.getByLabel('Hora inicial', { exact: true }).fill('10:00');
  const credentialing = creating.locator('#event-form-credentialing');
  await credentialing.locator(':scope > summary').click();
  const individualMode = credentialing.getByRole('checkbox', {
    name: 'Credenciamento individual por ingresso',
  });
  const rotatingMode = credentialing.getByRole('checkbox', {
    name: 'Confirmação de presença por QR Code rotativo',
  });
  assert.equal(await individualMode.isChecked(), false);
  assert.equal(await rotatingMode.isChecked(), false);
  await individualMode.check();
  const pageForm = creating.locator('#event-form-showcase');
  await pageForm.locator(':scope > summary').click();
  await pageForm.getByLabel('Apresentação').fill('Página preenchida antes de salvar.');
  await pageForm.getByLabel('Organizador').fill('Organizador fictício');
  await pageForm.getByText(address).waitFor();
  await pageForm.getByText(/Mapa centralizado na região do endereço/).waitFor();
  assert.equal(await pageForm.locator('.showcase-map-pin').count(), 0);
  await pools.owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
  await pageForm.getByLabel('Publicar a página junto com o evento').check();
  await creating.getByRole('button', { name: 'Publicar evento', exact: true }).click();
  const createdLink = admin.getByRole('link', { name: 'Abrir página' });
  await createdLink.waitFor();
  await admin
    .getByRole('navigation', { name: 'Menu do evento' })
    .getByRole('button', { name: 'Credenciamento' })
    .click();
  await admin.getByLabel('Código do ingresso').waitFor();
  assert.equal(await admin.getByRole('button', { name: 'Gerar QR de presença' }).count(), 0);
  await visitor.goto((await createdLink.getAttribute('href'))!);
  const automaticMap = visitor.getByTitle('Mapa com o local do evento marcado');
  await automaticMap.scrollIntoViewIfNeeded();
  await visitor
    .frameLocator('iframe[title="Mapa com o local do evento marcado"]')
    .getByText('Mapa de teste', { exact: true })
    .waitFor();
  const markerUrl = new URL((await automaticMap.getAttribute('src'))!);
  assert.equal(markerUrl.searchParams.get('marker'), '-8.06,-34.88');
  assert.equal(geocoderRequests, 1);
  await visitor.reload();
  await visitor.getByTitle('Mapa com o local do evento marcado').waitFor();
  assert.equal(geocoderRequests, 1);
  await visitor.locator('.showcase-organizer').getByAltText(/GRGD/).waitFor();
  await admin
    .getByRole('navigation', { name: 'Menu do evento' })
    .getByRole('button', { name: 'Programação' })
    .click();
  const programEditor = admin.getByRole('region', { name: 'Editar programação' });
  await programEditor.getByRole('button', { name: 'Nova atividade' }).click();
  await programEditor.getByLabel('Título da atividade').fill('Mesa de abertura fictícia');
  await programEditor.getByLabel('Início', { exact: true }).fill('10:30');
  await programEditor.getByLabel('Fim', { exact: true }).fill('11:00');
  await programEditor.getByLabel('Palestrantes').fill('Palestrante de ensaio');
  await programEditor.getByLabel('Sala ou espaço').fill('Sala de ensaio');
  await programEditor.getByLabel('Divulgar na página do evento').check();
  await programEditor.getByRole('button', { name: 'Salvar programação' }).click();
  await programEditor.getByText('Programação salva.', { exact: true }).waitFor();
  await admin.reload();
  assert.equal(
    await programEditor.getByLabel('Título da atividade').inputValue(),
    'Mesa de abertura fictícia',
  );
  await visitor.reload();
  const publicProgram = visitor.getByRole('region', { name: 'Programação' });
  await publicProgram.getByText('Mesa de abertura fictícia').waitFor();
  await publicProgram.getByText('Palestrante de ensaio').waitFor();
  await publicProgram.getByText('Sala de ensaio').waitFor();
  await admin.getByRole('button', { name: 'Voltar à Agenda' }).click();
  const title = 'Encontro de Governo Digital';
  await admin
    .locator('.event-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Selecionar ' + title })
    .click();
  await admin
    .getByRole('complementary', { name: 'Inspetor rápido do evento' })
    .getByRole('heading', { name: title })
    .waitFor();
  await admin
    .locator('.event-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Gerenciar evento' })
    .click();
  const publicationNav = admin.getByRole('button', { name: 'Página do evento', exact: true });
  await publicationNav.focus();
  await admin.keyboard.press('Enter');
  const description = 'Demonstração do PRGD: encontro fictício sobre serviços digitais.';
  await admin.getByLabel('Apresentação').fill(description);
  await admin.getByText(address, { exact: true }).waitFor();
  await admin.getByLabel('Organizador').fill('Organizador fictício');
  await admin.getByText(/Mapa centralizado na região do endereço/).waitFor();
  const picker = admin.getByRole('region', { name: 'Mapa para marcar o local' });
  assert.equal(await admin.getByLabel('Link do marcador ou coordenadas').count(), 0);
  await picker.locator('img.leaflet-tile-loaded').first().waitFor();
  await admin.getByRole('button', { name: 'Marcar centro do mapa' }).click();
  await picker.locator('.showcase-map-pin').waitFor();
  await picker.click({ position: { x: 170, y: 100 } });
  await admin.getByText(/Marcador selecionado/).waitFor();
  await admin.getByLabel('E-mail institucional').fill('eventos@aurora.example');
  await admin.getByText('Identidade visual', { exact: true }).click();
  const cover = await admin.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 700;
    canvas.height = 360;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#143f61';
    ctx.fillRect(0, 0, 700, 360);
    ctx.fillStyle = '#47cdb1';
    ctx.fillRect(45, 57, 94, 9);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 43px Segoe UI, sans-serif';
    ctx.fillText('Encontro de', 45, 158);
    ctx.fillText('Governo Digital', 45, 210);
    ctx.font = '24px Segoe UI, sans-serif';
    ctx.fillText('Demonstração · Recife', 47, 283);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await admin.getByLabel('Capa', { exact: true }).setInputFiles({
    name: 'capa-ficticia.png',
    mimeType: 'image/png',
    buffer: Buffer.from(cover, 'base64'),
  });
  await admin.getByRole('button', { name: 'Remover capa' }).waitFor();
  await admin.getByLabel('Logomarca', { exact: true }).setInputFiles({
    name: 'logo-ficticia.png',
    mimeType: 'image/png',
    buffer: Buffer.from(cover, 'base64'),
  });
  await admin.getByRole('button', { name: 'Remover logomarca' }).waitFor();
  await admin.getByLabel('Cor de destaque').fill('#35a98d');
  await admin.getByRole('radio', { name: 'Verde' }).check();
  await admin.getByRole('button', { name: 'Prévia desktop' }).click();
  await admin.getByText(description, { exact: true }).waitFor();
  assert.match(
    (await admin.locator('.showcase-preview').getAttribute('style')) || '',
    /rgb\(145, 212, 193\)/,
  );
  assert.equal(await admin.locator('.showcase-preview .showcase-register-button').count(), 1);
  assert.equal(await admin.getByRole('link', { name: 'Fazer inscrição' }).count(), 0);
  await admin.screenshot({ path: output + '/divulgacao-previa-desktop.png', fullPage: true });
  await admin.getByRole('button', { name: 'Prévia celular' }).click();
  const preview = await admin.locator('.showcase-preview').boundingBox();
  assert.ok(preview && preview.width <= 400);
  await admin.getByRole('button', { name: 'Editar', exact: true }).click();
  const savingMarker = admin.waitForResponse(
    (response: any) =>
      response.request().method() === 'POST' && response.url().endsWith('/divulgacao'),
  );
  await admin.getByRole('button', { name: 'Salvar rascunho' }).click();
  const {
    draft: { map: savedPin },
  } = await (await savingMarker).json();
  assert.ok(Math.abs(savedPin.latitude + 8.06) < 0.01);
  assert.ok(Math.abs(savedPin.longitude + 34.88) < 0.01);
  assert.notDeepEqual(savedPin, { latitude: -8.06, longitude: -34.88 });
  await admin.getByText('Rascunho salvo.').waitFor();
  assert.equal(await admin.getByRole('link', { name: 'Abrir página' }).count(), 0);
  await admin.getByRole('button', { name: 'Publicar página' }).click();
  const publicLink = admin.getByRole('link', { name: 'Abrir página' });
  await publicLink.waitFor();
  const href = (await publicLink.getAttribute('href'))!;
  const url = new URL(href);
  assert.equal(url.origin, base);
  assert.match(url.pathname, /^\/eventos\/encontro-de-governo-digital-/);
  await admin.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await admin.getByRole('button', { name: 'Copiar link' }).click();
  await admin.getByText('Link copiado.').waitFor();
  assert.equal(await admin.evaluate(() => navigator.clipboard.readText()), url.href);
  await visitor.goto(url.href);
  await visitor.reload();
  await visitor.getByRole('heading', { name: title }).waitFor();
  assert.match(
    (await visitor.locator('.public-event-page').getAttribute('style')) || '',
    /rgb\(145, 212, 193\)/,
  );
  assert.equal(
    await visitor.locator('.showcase-cover').evaluate((img: HTMLImageElement) => img.naturalWidth),
    700,
  );
  assert.equal(
    await visitor
      .locator('.showcase-summary')
      .evaluate((summary: HTMLElement) => getComputedStyle(summary).borderInlineStartColor),
    'rgb(53, 169, 141)',
  );
  assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(
    await visitor.getByRole('link', { name: 'Entrar em contato' }).getAttribute('href'),
    'mailto:eventos@aurora.example',
  );
  const blocks = await visitor.locator('.event-showcase').evaluate((surface: HTMLElement) =>
    Array.from(surface.children)
      .slice(1)
      .map((element) => element.className),
  );
  assert.deepEqual(blocks, [
    'showcase-cover-frame',
    'showcase-summary',
    'showcase-about',
    'showcase-map',
    'showcase-organizer',
  ]);
  await visitor.locator('.showcase-summary').getByText(address, { exact: true }).waitFor();
  const summaryRegistration = visitor
    .locator('.showcase-summary')
    .getByRole('link', { name: 'Fazer inscrição' });
  assert.equal(await visitor.getByRole('link', { name: 'Fazer inscrição' }).count(), 1);
  assert.equal(await visitor.getByText('Inscrições abertas', { exact: true }).count(), 0);
  for (const width of [1440, 390]) {
    await visitor.setViewportSize({ width, height: 844 });
    const locationBox = await visitor
      .locator('.showcase-summary')
      .getByText(address, { exact: true })
      .boundingBox();
    const summaryButton = await summaryRegistration.boundingBox();
    assert.ok(
      locationBox && summaryButton && summaryButton.y >= locationBox.y + locationBox.height + 32,
    );
  }
  const registrationUrl = '/?evento=' + ids.event;
  assert.equal(await summaryRegistration.getAttribute('href'), registrationUrl);
  const map = visitor.getByTitle('Mapa com o local do evento marcado');
  await map.scrollIntoViewIfNeeded();
  const src = new URL((await map.getAttribute('src'))!);
  assert.equal(src.origin, 'https://www.openstreetmap.org');
  assert.equal(src.searchParams.get('marker'), `${savedPin.latitude},${savedPin.longitude}`);
  await visitor.locator('.showcase-organizer').getByText('Organizador fictício').waitFor();
  const organizer = visitor.locator('.showcase-organizer');
  await organizer.getByAltText('Logomarca do organizador').waitFor();
  const centered = await organizer.evaluate((section: HTMLElement) => {
    const parent = section.getBoundingClientRect();
    return [...section.children].every((child) => {
      const box = child.getBoundingClientRect();
      return Math.abs((box.left + box.right - parent.left - parent.right) / 2) < 3;
    });
  });
  assert.equal(centered, true);
  const googleMapLink = visitor.locator(
    '.showcase-map a[href^="https://www.google.com/maps/search/"]',
  );
  assert.equal(await googleMapLink.count(), 1);
  assert.match(
    (await googleMapLink.getAttribute('href')) || '',
    /\?api=1&query=-?\d+(?:\.\d+)?%2C-?\d+(?:\.\d+)?$/,
  );
  await visitor.screenshot({ path: output + '/divulgacao-publica-celular.png', fullPage: true });

  await admin.getByLabel('Apresentação').fill('Novo rascunho de demonstração');
  const identitySection = admin.locator('details.showcase-identity');
  if (!(await identitySection.evaluate((section: HTMLDetailsElement) => section.open)))
    await identitySection.locator('summary').click();
  await admin.getByLabel('Enviar imagem de fundo').setInputFiles({
    name: 'fundo-ficticio.png',
    mimeType: 'image/png',
    buffer: Buffer.from(cover, 'base64'),
  });
  await admin.getByAltText('Prévia do plano de fundo').waitFor();
  await admin.getByRole('button', { name: 'Salvar rascunho' }).click();
  await admin.getByText('Rascunho salvo.').waitFor();
  await visitor.reload();
  await visitor.getByText(description, { exact: true }).waitFor();
  assert.match(
    (await visitor.locator('.public-event-page').getAttribute('style')) || '',
    /rgb\(145, 212, 193\)/,
  );
  await admin.getByRole('button', { name: 'Publicar alterações' }).click();
  await admin.getByText('Página do evento publicada.').waitFor();
  await visitor.reload();
  await visitor.getByRole('heading', { name: title }).waitFor();
  assert.match(
    (await visitor.locator('.public-event-page').getAttribute('style')) || '',
    /data:image\/webp;base64/,
  );
  await visitor.evaluate((eventId: string) => {
    sessionStorage.setItem(
      'prgd-attendance-destination',
      JSON.stringify({ mode: 'participant', eventId }),
    );
  }, ids.restrictedEvent);
  await summaryRegistration.click();
  await visitor.getByLabel('Conta de desenvolvimento').waitFor();
  // Simula o retorno do provedor à raiz sem a query original.
  await visitor.goto(base);
  await login(visitor, 'Pessoa sem vínculo aprovado');
  await visitor.getByRole('dialog').getByRole('heading', { name: title }).waitFor();
  await visitor.getByRole('button', { name: 'Confirmar minha inscrição' }).click();
  await visitor.getByText('Sua inscrição foi confirmada. Consulte Minhas inscrições.').waitFor();
  const openMenu = visitor.getByRole('button', { name: 'Abrir menu', exact: true });
  if (await openMenu.isVisible()) await openMenu.click();
  await visitor
    .locator('.workspace-navigation')
    .getByRole('button', { name: 'Minhas inscrições', exact: true })
    .click();
  await visitor.getByRole('button', { name: 'Comprovante de inscrição' }).click();
  const ticket = visitor.getByRole('dialog', { name: 'Comprovante de inscrição' });
  await ticket.getByRole('img', { name: 'QR Code do ingresso' }).waitFor();
  const holder = 'Pessoa sem vínculo aprovado';
  await ticket.getByText(holder, { exact: true }).waitFor();
  assert.ok(await ticket.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1));
  await visitor.screenshot({ path: resolve(output, 'ingresso-celular.png') });
  const credential = await ticket.locator('code').innerText();
  assert.match(credential, /^PRGD1:[0-9a-f-]{36}$/);
  const receipt = ticket.getByRole('link', { name: 'Exportar PDF' });
  assert.ok(
    await receipt.evaluate((el: HTMLElement) => {
      const bounds = el.getBoundingClientRect();
      const dialog = el.closest('dialog')!.getBoundingClientRect();
      return bounds.top >= dialog.top && bounds.bottom <= dialog.bottom;
    }),
  );
  const pdf = await visitor.request.get(new URL((await receipt.getAttribute('href'))!, base).href);
  assert.equal(pdf.status(), 200);
  assert.equal((await pdf.body()).subarray(0, 4).toString(), '%PDF');
  const [download] = await Promise.all([visitor.waitForEvent('download'), receipt.click()]);
  assert.match(download.suggestedFilename(), /^comprovante-inscricao-.*\.pdf$/);
  await ticket.getByRole('button', { name: 'Fechar', exact: true }).click();
  await visitor.goto(url.href);
  const myRegistration = visitor.getByRole('link', { name: 'Ver minha inscrição' });
  await myRegistration.waitFor();

  const {
    rows: [registrationWindow],
  } = await pools.owner.query<{ registration_closes_at: string }>(
    'SELECT registration_closes_at::text FROM events WHERE id=$1',
    [ids.event],
  );
  await pools.owner.query(
    "UPDATE events SET registration_closes_at=now()-interval '1 minute' WHERE id=$1",
    [ids.event],
  );
  const registrationAfterClosing = visitor.waitForResponse((response: any) =>
    response.url().endsWith('/api/area-eventos/' + ids.event),
  );
  await visitor.reload();
  await visitor.getByRole('heading', { name: title }).waitFor();
  assert.equal((await (await registrationAfterClosing).json()).registration.status, 'confirmed');
  await visitor.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await visitor.locator('.showcase-register-button').count(), 0);
  assert.equal(await visitor.getByText('Inscrições encerradas', { exact: true }).count(), 0);
  await pools.owner.query('UPDATE events SET registration_closes_at=$1 WHERE id=$2', [
    registrationWindow.registration_closes_at,
    ids.event,
  ]);

  await admin.getByRole('button', { name: 'Retirar divulgação' }).click();
  await admin.getByRole('button', { name: 'Confirmar retirada' }).click();
  await admin.getByText('Divulgação retirada.').waitFor();
  await visitor.reload();
  await visitor.getByRole('heading', { name: 'Página do evento indisponível.' }).waitFor();
  const navigation = admin.getByRole('navigation', { name: 'Menu do evento' });
  await navigation.getByRole('button', { name: 'Inscrições', exact: true }).click();
  await admin.locator('tbody').getByText('pessoa@aurora.example', { exact: true }).waitFor();
  assert.equal(await admin.locator('tbody tr').count(), 1);
  await admin.getByLabel('Buscar inscrição').fill('sem correspondência');
  await admin.getByText('Nenhuma inscrição encontrada.', { exact: true }).waitFor();
  await admin.getByLabel('Buscar inscrição').fill('pessoa@aurora.example');
  await admin.getByLabel('Selecionar órgão').selectOption(ids.aurora);
  await admin.locator('tbody').getByText('pessoa@aurora.example', { exact: true }).waitFor();
  await navigation.getByRole('button', { name: 'Visão geral', exact: true }).click();
  await admin.getByRole('button', { name: 'Acompanhamento', exact: true }).click();
  assert.equal(await admin.getByRole('button', { name: 'Gerenciar presença' }).count(), 0);
  assert.equal(await admin.getByRole('button', { name: 'Gerar QR de presença' }).count(), 0);
  await navigation.getByRole('button', { name: 'Credenciamento', exact: true }).click();
  const presenceSwitch = admin.getByRole('switch', {
    name: 'Habilitar botão de confirmar presença',
  });
  assert.equal(await presenceSwitch.getAttribute('aria-checked'), 'true');
  await presenceSwitch.click();
  await admin.locator('.event-presence-switch[aria-checked="false"]').waitFor();
  assert.equal(await presenceSwitch.getAttribute('aria-checked'), 'false');
  await navigation.getByRole('button', { name: 'Visão geral', exact: true }).click();
  await navigation.getByRole('button', { name: 'Credenciamento', exact: true }).click();
  assert.equal(await presenceSwitch.getAttribute('aria-checked'), 'false');
  await presenceSwitch.click();
  await admin.locator('.event-presence-switch[aria-checked="true"]').waitFor();
  assert.equal(await presenceSwitch.getAttribute('aria-checked'), 'true');
  await admin.getByLabel('Código do ingresso').fill(credential);
  await admin.getByLabel('Código do ingresso').press('Enter');
  await admin.getByText('Inscrição confirmada', { exact: true }).waitFor();
  await admin.getByText(holder + ' · ' + title, { exact: true }).waitFor();
  await admin.screenshot({ path: resolve(output, 'credenciamento-organizador.png') });
  await navigation.getByRole('button', { name: 'Relatórios', exact: true }).click();
  await admin.getByRole('heading', { name: 'Relatórios', exact: true }).waitFor();
  await admin.getByRole('columnheader', { name: 'Inscritos' }).waitFor();
  const [reportCsv] = await Promise.all([
    admin.waitForEvent('download'),
    admin.getByRole('button', { name: 'Exportar CSV' }).click(),
  ]);
  assert.match(await readFile(await reportCsv.path(), 'utf8'), /Órgão;|"Órgão";/);
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.getByRole('heading', { name: 'Relatórios', exact: true }).waitFor();
  assert.equal(
    await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    true,
  );
  await admin.screenshot({ path: resolve(output, 'relatorios-evento-mobile.png') });
  await admin.setViewportSize({ width: 1440, height: 960 });
  await navigation.getByRole('button', { name: 'Credenciamento', exact: true }).click();
  await admin.getByRole('button', { name: 'Gerar QR de presença' }).click();
  await admin.getByAltText('QR Code para acessar a presença deste evento').waitFor();
  await admin
    .getByLabel('Código atual de presença')
    .getByText(/^\d{6}$/)
    .waitFor();
  await admin.getByRole('button', { name: 'Voltar ao sistema' }).click();
  await admin.waitForURL('**/#eventos/' + ids.event + '/credenciamento');
  await navigation.getByRole('button', { name: 'Inscrições', exact: true }).waitFor();
  await pools.owner.query(
    "UPDATE event_venues SET name='Auditório ICSAU',address='Rua do Cadastro Corrigido',address_number='s/n' WHERE id=$1",
    [venue],
  );
  await pools.owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
  await navigation.getByRole('button', { name: 'Configuração', exact: true }).click();
  const editing = admin.locator('.event-editor-page');
  const refreshAddress = editing.getByLabel('Atualizar endereço pelo cadastro de Locais');
  await refreshAddress.check();
  const corrected = 'Rua do Cadastro Corrigido, s/n · Bairro Exemplo · Recife - PE · 50000-000';
  await editing.getByText(corrected, { exact: true }).waitFor();
  await editing.getByLabel('Motivo da edição').fill('Endereço atualizado no cadastro de locais');
  await editing.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
  await admin.getByText(/Evento atualizado/).waitFor();
  await navigation.getByRole('button', { name: 'Página do evento', exact: true }).click();
  await admin.getByText(corrected, { exact: true }).waitFor();
  await admin.getByText(/Mapa centralizado na região do endereço/).waitFor();
  assert.equal(await admin.locator('.showcase-map-pin').count(), 0);
  await pools.owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
  await admin.getByRole('button', { name: 'Publicar página', exact: true }).click();
  await admin.getByText('Página do evento publicada.', { exact: true }).waitFor();
  await visitor.goto(url.href);
  await visitor.locator('.showcase-summary').getByText(corrected, { exact: true }).waitFor();
  const mapAfterEdit = visitor.getByTitle('Mapa com o local do evento marcado');
  await mapAfterEdit.waitFor();
  assert.equal(
    new URL((await mapAfterEdit.getAttribute('src'))!).searchParams.get('marker'),
    '-8.07,-34.89',
  );
  assert.deepEqual(jsErrors, []);
  console.log(
    'Criação, mapa, programação, filtros de inscrições, comprovante e QR ativo verificados.',
  );
  console.log(output);
} finally {
  await browser.close();
  await app.close();
  globalThis.fetch = internetFetch;
  await pools.close();
}
