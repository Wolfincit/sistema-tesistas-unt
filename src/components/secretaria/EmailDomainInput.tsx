import React, { useEffect, useState } from 'react';
import { esCorreoValidoEstricto } from '../../utils/peruDateUtils';

const DOMINIOS_PREDEFINIDOS = [
  '@unitru.edu.pe',
  '@gmail.com',
  '@hotmail.com',
  '@outlook.com'
] as const;

type DominioOpcion = (typeof DOMINIOS_PREDEFINIDOS)[number] | 'otro';

interface EmailDomainInputProps {
  value: string;
  onChange: (fullEmail: string) => void;
  placeholder?: string;
  accent?: 'slate' | 'sky';
  className?: string;
}

function descomponerCorreo(raw: string): { usuario: string; dominio: DominioOpcion } {
  const limpio = String(raw || '').trim().toLowerCase();
  if (!limpio) return { usuario: '', dominio: '@unitru.edu.pe' };

  const atIdx = limpio.indexOf('@');
  if (atIdx < 0) {
    return { usuario: limpio, dominio: '@unitru.edu.pe' };
  }

  const dom = limpio.slice(atIdx);
  const match = DOMINIOS_PREDEFINIDOS.find((d) => d === dom);
  if (match) {
    return { usuario: limpio.slice(0, atIdx), dominio: match };
  }
  return { usuario: limpio, dominio: 'otro' };
}

/**
 * Campo rápido de correo institucional/personal:
 * La secretaria solo escribe el inicio (ej. "jcorrea") y el dominio viene predefinido
 * en orden: @unitru.edu.pe, @gmail.com, @hotmail.com, @outlook.com, u Otro.
 * Si pega un correo completo, detecta el dominio automáticamente.
 */
export const EmailDomainInput: React.FC<EmailDomainInputProps> = ({
  value,
  onChange,
  placeholder = 'usuario',
  accent = 'slate',
  className = ''
}) => {
  const [dominio, setDominio] = useState<DominioOpcion>(() => descomponerCorreo(value).dominio);
  const [usuario, setUsuario] = useState<string>(() => descomponerCorreo(value).usuario);

  useEffect(() => {
    const parsed = descomponerCorreo(value);
    if (!String(value || '').trim()) {
      setUsuario('');
      return;
    }
    setUsuario(parsed.usuario);
    setDominio(parsed.dominio);
  }, [value]);

  const emitir = (nextUser: string, nextDom: DominioOpcion) => {
    const clean = nextUser.replace(/\s+/g, '').toLowerCase();
    if (!clean) {
      onChange('');
      return;
    }
    if (nextDom === 'otro') {
      onChange(clean);
      return;
    }
    const soloUsuario = clean.includes('@') ? clean.slice(0, clean.indexOf('@')) : clean;
    onChange(soloUsuario ? `${soloUsuario}${nextDom}` : '');
  };

  const handleUserChange = (raw: string) => {
    const clean = raw.replace(/\s+/g, '').toLowerCase();
    // Si pega o escribe un correo completo con @dominio
    if (clean.includes('@') && dominio !== 'otro') {
      const atIdx = clean.indexOf('@');
      const domPart = clean.slice(atIdx);
      const matched = DOMINIOS_PREDEFINIDOS.find((d) => d === domPart);
      if (matched) {
        const userPart = clean.slice(0, atIdx);
        setUsuario(userPart);
        setDominio(matched);
        emitir(userPart, matched);
        return;
      }
      if (domPart.includes('.')) {
        setUsuario(clean);
        setDominio('otro');
        emitir(clean, 'otro');
        return;
      }
    }
    setUsuario(clean);
    emitir(clean, dominio);
  };

  const handleDominioChange = (nextDom: DominioOpcion) => {
    setDominio(nextDom);
    if (nextDom === 'otro') {
      const combinado =
        usuario && !usuario.includes('@') && dominio !== 'otro'
          ? `${usuario}${dominio}`
          : usuario;
      setUsuario(combinado);
      emitir(combinado, 'otro');
      return;
    }
    const soloUser = usuario.includes('@') ? usuario.slice(0, usuario.indexOf('@')) : usuario;
    setUsuario(soloUser);
    emitir(soloUser, nextDom);
  };

  const invalido = Boolean(value.trim()) && !esCorreoValidoEstricto(value);
  const borderColor = invalido
    ? 'border-rose-400 bg-rose-50/30'
    : accent === 'sky'
      ? 'border-sky-200 bg-white focus-within:border-[#082F64]'
      : 'border-slate-300 bg-white focus-within:border-[#082F64]';

  const selectBg =
    accent === 'sky'
      ? 'bg-sky-100/70 border-l border-sky-200 text-sky-950'
      : 'bg-slate-100 border-l border-slate-200 text-slate-700';

  return (
    <div className={className}>
      <div className={`flex items-center rounded-xl border overflow-hidden transition-colors ${borderColor}`}>
        <input
          type="text"
          value={usuario}
          onChange={(e) => handleUserChange(e.target.value)}
          placeholder={dominio === 'otro' ? 'correo@dominio.com' : placeholder}
          className="w-full p-2 bg-transparent font-mono text-slate-900 placeholder:text-slate-400 focus:outline-hidden min-w-0 text-xs"
        />
        <select
          value={dominio}
          onChange={(e) => handleDominioChange(e.target.value as DominioOpcion)}
          aria-label="Dominio de correo"
          className={`py-2 pl-1.5 pr-1 font-mono font-bold text-[11px] focus:outline-hidden cursor-pointer shrink-0 max-w-[126px] ${selectBg}`}
        >
          <option value="@unitru.edu.pe">@unitru.edu.pe</option>
          <option value="@gmail.com">@gmail.com</option>
          <option value="@hotmail.com">@hotmail.com</option>
          <option value="@outlook.com">@outlook.com</option>
          <option value="otro">Otro...</option>
        </select>
      </div>
      {invalido && (
        <p className="text-[10px] text-rose-600 font-semibold mt-0.5">
          Revisa el formato del correo (sin espacios ni dobles puntos).
        </p>
      )}
    </div>
  );
};
