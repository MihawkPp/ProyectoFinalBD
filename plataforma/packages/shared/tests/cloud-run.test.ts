import { afterEach, describe, expect, it, vi } from 'vitest';
import { cabecerasCloudRun, limpiarCacheCloudRun } from '../src/cloud-run';

const jwtQueVence = (segundos: number) =>
  [
    'h',
    Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + segundos })).toString('base64url'),
    'f',
  ].join('.');

describe('autenticación IAM de Cloud Run', () => {
  afterEach(() => {
    delete process.env.CLOUD_RUN_AUTH;
    vi.unstubAllGlobals();
    limpiarCacheCloudRun();
  });

  it('fuera de Cloud Run no agrega cabeceras ni llama a metadatos', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await cabecerasCloudRun('https://catalogo-1.us-east4.run.app/internal/x')).toEqual({});
    expect(f).not.toHaveBeenCalled();
  });

  it('pide el token para el origen del servicio y lo reutiliza mientras no vence', async () => {
    process.env.CLOUD_RUN_AUTH = 'true';
    const token = jwtQueVence(3600);
    const f = vi.fn(async (..._args: unknown[]) => new Response(token));
    vi.stubGlobal('fetch', f);

    const a = await cabecerasCloudRun('https://catalogo-1.us-east4.run.app/internal/productos?ids=1');
    const b = await cabecerasCloudRun('https://catalogo-1.us-east4.run.app/ready');
    expect(a).toEqual({ 'x-serverless-authorization': `Bearer ${token}` });
    expect(b).toEqual(a);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('audience=' + encodeURIComponent('https://catalogo-1.us-east4.run.app'));
    expect((init.headers as Record<string, string>)['Metadata-Flavor']).toBe('Google');
  });

  it('renueva el token cuando le quedan menos de 5 minutos', async () => {
    process.env.CLOUD_RUN_AUTH = 'true';
    const f = vi.fn(async (..._args: unknown[]) => new Response(jwtQueVence(60)));
    vi.stubGlobal('fetch', f);
    await cabecerasCloudRun('https://ventas-1.us-east4.run.app');
    await cabecerasCloudRun('https://ventas-1.us-east4.run.app');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('falla si el servidor de metadatos no responde bien', async () => {
    process.env.CLOUD_RUN_AUTH = 'true';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 500 })),
    );
    await expect(cabecerasCloudRun('https://compras-1.us-east4.run.app')).rejects.toThrow(/metadatos/);
  });
});
