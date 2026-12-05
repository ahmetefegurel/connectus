import type {
  Carrier,
  Category,
  Conversation,
  CreateProductInput,
  LoginResponse,
  Me,
  Message,
  OrderDetail,
  OrderListItem,
  SellerProduct,
  SendMessageResponse,
  UpdateProductInput,
} from "./types";

/**
 * Fiziksel telefonda "localhost" telefonun kendisidir; EXPO_PUBLIC_API_URL'i
 * bilgisayarın yerel ağ IP'si ile verin (ör. http://192.168.1.20:4000).
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");

/** API hataları {code, message} biçiminde gelir; message Türkçedir ve kullanıcıya gösterilir. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let authToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Oturum süresi dolduğunda (401) çağrılır — auth context kullanıcıyı çıkışa yönlendirir. */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

/** Hata nesnesinden kullanıcıya gösterilecek Türkçe mesajı çıkarır. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return "Beklenmeyen bir hata oluştu";
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.");
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = (data ?? {}) as { code?: string; message?: string };
    if (res.status === 401 && authToken && path !== "/auth/login") {
      unauthorizedHandler?.();
    }
    throw new ApiError(
      res.status,
      err.code ?? "HTTP_ERROR",
      err.message ?? (res.status === 401 ? "Oturumunuzun süresi doldu, lütfen tekrar giriş yapın" : "Beklenmeyen bir hata oluştu"),
    );
  }
  return data as T;
}

/** Uç noktalar — sözleşmeler apps/api/src/modules/* routes.ts ile birebir. */
export const api = {
  // identity
  login: (email: string, password: string) => request<LoginResponse>("POST", "/auth/login", { email, password }),
  me: () => request<Me>("GET", "/me"),

  // catalog
  categories: () => request<Category[]>("GET", "/categories"),
  sellerProducts: () => request<SellerProduct[]>("GET", "/seller/products"),
  createProduct: (input: CreateProductInput) => request<SellerProduct>("POST", "/seller/products", input),
  updateProduct: (id: string, input: UpdateProductInput) =>
    request<{ ok: true }>("PATCH", `/seller/products/${id}`, input),
  confirmPrices: () => request<{ confirmed: number }>("POST", "/seller/products/confirm-prices", {}),

  // trade
  sellerOrders: () => request<OrderListItem[]>("GET", "/seller/orders"),
  order: (id: string) => request<OrderDetail>("GET", `/orders/${id}`),
  carriers: () => request<Carrier[]>("GET", "/meta/carriers"),
  attachInvoice: (id: string, ettn: string, url?: string) =>
    request<{ ok: true }>("POST", `/seller/orders/${id}/invoice`, { ettn, url }),
  ship: (id: string, input: { carrierCode: string; trackingNumber?: string; proofPhotoUrl?: string }) =>
    request<{ ok: true }>("POST", `/seller/orders/${id}/ship`, input),
  deliverWithPin: (id: string, pin: string) => request<unknown>("POST", `/seller/orders/${id}/deliver-with-pin`, { pin }),
  cancel: (id: string, reason: string) => request<{ ok: true }>("POST", `/seller/orders/${id}/cancel`, { reason }),

  // messaging
  conversations: () => request<Conversation[]>("GET", "/conversations"),
  messages: (conversationId: string) => request<Message[]>("GET", `/conversations/${conversationId}/messages`),
  sendMessage: (conversationId: string, body: string) =>
    request<SendMessageResponse>("POST", `/conversations/${conversationId}/messages`, { body }),
};
