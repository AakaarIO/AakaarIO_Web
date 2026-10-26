-- Separate databases (and, in production, separate clusters) for the two
-- services: they share nothing but the network contract.
CREATE DATABASE aakaario OWNER platform;
