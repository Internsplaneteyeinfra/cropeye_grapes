export declare const MOCK_ACCESS_TOKEN: string;

export type MockAuthUser = {
  phone_number: string;
  password: string;
  role: string;
  name: string;
  id?: number | string;
};

export declare function mockLogin(
  phone_number: string,
  password: string
): MockAuthUser | null;

export declare function mockLogout(): void;

export declare function getMockUser(): MockAuthUser | null;
