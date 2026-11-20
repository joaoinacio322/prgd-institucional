ALTER TABLE event_venues
  ADD COLUMN postal_code varchar(8) CHECK (postal_code ~ '^[0-9]{8}$'),
  ADD COLUMN state varchar(2) CHECK (state ~ '^[A-Z]{2}$'),
  ADD COLUMN address_number varchar(30),
  ADD COLUMN address_reference varchar(250);
