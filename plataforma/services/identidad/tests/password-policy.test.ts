import { describe, expect, it } from 'vitest';
import { problemasPolitica } from '../src/services/password-policy';

describe('política de contraseñas', () => {
  it('acepta una contraseña robusta', () => expect(problemasPolitica('Segura2026xy', 'user_1')).toEqual([]));
  it('rechaza cortas, sin mayúscula/número o con el usuario', () => {
    expect(problemasPolitica('Pass_2026')).toContain('Debe tener al menos 10 caracteres.');
    expect(problemasPolitica('todominusculas1')).toContain('Debe incluir una letra mayúscula.');
    expect(problemasPolitica('SinNumerosAqui')).toContain('Debe incluir un número.');
    expect(problemasPolitica('Xuser_77abc9', 'user_77')).toContain('No puede contener el nombre de usuario.');
  });
});
