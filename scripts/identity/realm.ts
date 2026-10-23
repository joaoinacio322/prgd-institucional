/** Realm exclusivo para o piloto local. Nunca importar no ambiente institucional. */
export function pilotRealm(clientSecret: string) {
  return {
    realm: 'prgd-piloto',
    enabled: true,
    sslRequired: 'none',
    registrationAllowed: false,
    resetPasswordAllowed: false,
    rememberMe: false,
    loginWithEmailAllowed: false,
    duplicateEmailsAllowed: false,
    bruteForceProtected: true,
    failureFactor: 5,
    waitIncrementSeconds: 60,
    maxFailureWaitSeconds: 900,
    passwordPolicy: 'length(14)',
    otpPolicyType: 'totp',
    otpPolicyAlgorithm: 'HmacSHA1',
    otpPolicyDigits: 6,
    otpPolicyPeriod: 30,
    otpPolicyLookAheadWindow: 1,
    otpPolicyCodeReusable: false,
    browserFlow: 'prgd-password-otp',
    authenticatorConfig: ['pwd', 'otp'].map((value) => ({
      alias: 'prgd-' + value,
      config: { 'default.reference.value': value, 'default.reference.maxAge': '300' },
    })),
    authenticationFlows: [
      {
        alias: 'prgd-password-otp',
        description: 'Senha e OTP obrigatórios',
        providerId: 'basic-flow',
        topLevel: true,
        builtIn: false,
        authenticationExecutions: [
          {
            authenticator: 'auth-username-password-form',
            requirement: 'REQUIRED',
            priority: 10,
            authenticatorFlow: false,
            authenticatorConfig: 'prgd-pwd',
          },
          {
            authenticator: 'auth-otp-form',
            requirement: 'REQUIRED',
            priority: 20,
            authenticatorFlow: false,
            authenticatorConfig: 'prgd-otp',
          },
        ],
      },
    ],
    clients: [
      {
        clientId: 'prgd',
        enabled: true,
        protocol: 'openid-connect',
        publicClient: false,
        secret: clientSecret,
        standardFlowEnabled: true,
        directAccessGrantsEnabled: false,
        implicitFlowEnabled: false,
        serviceAccountsEnabled: false,
        redirectUris: ['http://127.0.0.1:3001/auth/callback'],
        webOrigins: ['http://127.0.0.1:3001'],
        attributes: { 'pkce.code.challenge.method': 'S256' },
        // basic fornece sub e auth_time nas versões atuais do Keycloak.
        defaultClientScopes: ['basic', 'profile', 'email'],
        protocolMappers: [
          {
            name: 'Métodos realmente executados',
            protocol: 'openid-connect',
            protocolMapper: 'oidc-amr-mapper',
            config: { 'id.token.claim': 'true', 'access.token.claim': 'true' },
          },
        ],
      },
    ],
    eventsEnabled: true,
    eventsExpiration: 604800,
    adminEventsEnabled: true,
    adminEventsDetailsEnabled: false,
  };
}
