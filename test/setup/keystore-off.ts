/**
 * Loaded first by npm test and npm run test:e2e (node --import). The guardian
 * folders the tests make are throwaway ones, so their secret files stay in
 * clear text (WARRANT_KEYSTORE=off) instead of going to this computer's
 * keystore. The tests of the keystore pass their own settings.
 */
process.env.WARRANT_KEYSTORE ??= "off";

export {};
