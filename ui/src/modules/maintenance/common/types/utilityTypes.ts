// Union of an object type's values: the type of a constants map's entries.
export type ValueOf<T> = T[keyof T]
