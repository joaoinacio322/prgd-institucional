ALTER TABLE event_venues
  ADD COLUMN contact_name_1 varchar(150),
  ADD COLUMN contact_phone_1 varchar(11) CHECK (contact_phone_1 ~ '^[0-9]{10,11}$'),
  ADD COLUMN contact_name_2 varchar(150),
  ADD COLUMN contact_phone_2 varchar(11) CHECK (contact_phone_2 ~ '^[0-9]{10,11}$');
