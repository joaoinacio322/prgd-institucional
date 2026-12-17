-- A opção do evento controla a confirmação pelo participante sem alterar o QR do ingresso.
-- O padrão mantém a configuração de eventos já publicados; a equipe pode desligar no painel.
ALTER TABLE events
  ADD COLUMN presence_button_enabled boolean NOT NULL DEFAULT true;
