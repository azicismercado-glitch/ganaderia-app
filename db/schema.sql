-- Esquema de base de datos — Diagnóstico de Ganadería Sostenible (CFI)
-- PostgreSQL

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('tecnico','provincia','cfi','lector')),
  nombre TEXT NOT NULL,
  rol_label TEXT NOT NULL,
  email TEXT NOT NULL,
  provincia TEXT,
  -- Pendiente de seguridad de la app de riego: ya no hay contraseñas fijas.
  -- El usuario nuevo tiene que cambiarla en el primer ingreso.
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS diagnosticos (
  id SERIAL PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  doc_status TEXT NOT NULL DEFAULT 'borrador'
    CHECK (doc_status IN ('borrador','firmado_tecnico','firmado_provincia','firmado_cfi')),
  rejection JSONB,
  informe_conformidad TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS signatures (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER NOT NULL REFERENCES diagnosticos(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('tecnico','provincia','cfi')),
  usuario TEXT NOT NULL,
  ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  geo TEXT,
  hash TEXT NOT NULL,              -- SHA-256 del contenido firmado
  signature_image TEXT,            -- PNG en base64 capturado del canvas
  con_observaciones BOOLEAN NOT NULL DEFAULT false,
  observaciones TEXT DEFAULT '',
  informe TEXT,
  calculos JSONB,                  -- valores calculados al firmar el técnico
  UNIQUE (diagnostico_id, role)
);
ALTER TABLE signatures ADD COLUMN IF NOT EXISTS calculos JSONB;

CREATE TABLE IF NOT EXISTS historial (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER NOT NULL REFERENCES diagnosticos(id) ON DELETE CASCADE,
  ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  usuario TEXT NOT NULL,
  evento TEXT NOT NULL,
  detalle TEXT DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'ok'
);

CREATE TABLE IF NOT EXISTS fotos (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER NOT NULL REFERENCES diagnosticos(id) ON DELETE CASCADE,
  slot_index INTEGER NOT NULL,
  filename TEXT NOT NULL,          -- public_id de Cloudinary
  mimetype TEXT,
  url TEXT,
  lat NUMERIC,
  lng NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (diagnostico_id, slot_index)
);

CREATE TABLE IF NOT EXISTS emails (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER REFERENCES diagnosticos(id) ON DELETE SET NULL,
  to_email TEXT NOT NULL,
  to_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  leido BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Visitas de seguimiento: tabla aparte para no tocar nunca el contenido
-- firmado (diagnosticos.data), sobre el que se calcula la huella de firma.
CREATE TABLE IF NOT EXISTS seguimiento_visitas (
  id SERIAL PRIMARY KEY,
  diagnostico_id INTEGER NOT NULL REFERENCES diagnosticos(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  avance_obra INTEGER CHECK (avance_obra BETWEEN 0 AND 100),
  indicadores JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Monitoreo regenerativo (EOV) por sitio, cuando el módulo está activo.
  sitios JSONB NOT NULL DEFAULT '[]'::jsonb,
  observaciones TEXT NOT NULL DEFAULT '',
  usuario TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE seguimiento_visitas ADD COLUMN IF NOT EXISTS sitios JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_signatures_diag ON signatures(diagnostico_id);
CREATE INDEX IF NOT EXISTS idx_historial_diag ON historial(diagnostico_id);
CREATE INDEX IF NOT EXISTS idx_fotos_diag ON fotos(diagnostico_id);
CREATE INDEX IF NOT EXISTS idx_emails_diag ON emails(diagnostico_id);
CREATE INDEX IF NOT EXISTS idx_seguimiento_diag ON seguimiento_visitas(diagnostico_id);
