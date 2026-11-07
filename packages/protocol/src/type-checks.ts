/** Type-level helpers used to prove that zod schemas match the @mobop/sim contract. */
export type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type Assert<T extends true> = T;
