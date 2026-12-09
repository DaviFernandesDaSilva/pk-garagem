// Atributos dos campos dos formulários (nome, tamanho máximo, obrigatoriedade).
//
// No Muse, isso vinha da macro `actionFields` do SDK, que lia os schemas
// zod das ações e gerava esses atributos sozinha. Aqui os valores são
// escritos à mão — são os mesmos limites dos schemas de `server/src/actions.ts`
// (ex.: nome do cliente até 120 caracteres, descrição da peça até 160).
// Se um limite mudar no servidor, atualize aqui também.

type FieldProps = {
  name: string;
  maxLength?: number;
  minLength?: number;
  min?: number;
  max?: number;
  required?: boolean;
};

export const FIELDS: {
  saveOrder: {
    serviceDate: FieldProps;
    items: { description: FieldProps; qty: FieldProps };
    laborItems: { description: FieldProps };
    notes: FieldProps;
  };
  listOrders: {
    text: FieldProps;
    date: FieldProps;
    phone: FieldProps;
  };
  getReport: { start: FieldProps; end: FieldProps };
  saveClient: {
    name: FieldProps;
    phone: FieldProps;
    address: FieldProps;
    notes: FieldProps;
  };
  saveVehicle: {
    description: FieldProps;
    plate: FieldProps;
    year: FieldProps;
    notes: FieldProps;
  };
  login: { password: FieldProps };
  changePassword: {
    currentPassword: FieldProps;
    newPassword: FieldProps;
    confirmPassword: FieldProps;
  };
  addUser: { name: FieldProps; password: FieldProps };
  saveSettings: {
    shopName: FieldProps;
    ownerName: FieldProps;
    phone: FieldProps;
    address: FieldProps;
    city: FieldProps;
    cep: FieldProps;
  };
} = {
  saveOrder: {
    serviceDate: { name: "serviceDate", required: true },
    items: {
      description: { name: "description", maxLength: 160, required: true },
      qty: { name: "qty", min: 1, max: 999 },
    },
    laborItems: {
      description: { name: "description", maxLength: 160, required: true },
    },
    notes: { name: "notes", maxLength: 1000 },
  },
  listOrders: {
    text: { name: "text", maxLength: 120 },
    date: { name: "date" },
    phone: { name: "phone", maxLength: 30 },
  },
  getReport: {
    start: { name: "start" },
    end: { name: "end" },
  },
  saveClient: {
    name: { name: "name", maxLength: 120, required: true },
    phone: { name: "phone", maxLength: 30 },
    address: { name: "address", maxLength: 200 },
    notes: { name: "notes", maxLength: 500 },
  },
  saveVehicle: {
    description: { name: "description", maxLength: 120, required: true },
    plate: { name: "plate", maxLength: 12 },
    year: { name: "year", maxLength: 10 },
    notes: { name: "notes", maxLength: 300 },
  },
  login: {
    password: { name: "password", required: true },
  },
  changePassword: {
    currentPassword: { name: "currentPassword", required: true },
    newPassword: { name: "newPassword", minLength: 8, required: true },
    confirmPassword: { name: "confirmPassword", required: true },
  },
  addUser: {
    name: { name: "name", maxLength: 80, required: true },
    password: { name: "password", minLength: 8, required: true },
  },
  saveSettings: {
    shopName: { name: "shopName", maxLength: 80, required: true },
    ownerName: { name: "ownerName", maxLength: 80 },
    phone: { name: "phone", maxLength: 30 },
    address: { name: "address", maxLength: 160 },
    city: { name: "city", maxLength: 60 },
    cep: { name: "cep", maxLength: 12 },
  },
};
