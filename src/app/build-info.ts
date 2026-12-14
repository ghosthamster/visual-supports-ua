// Replaced by Angular's --define only during npm run build.
declare const __VS_BUILD_DATE__: string;
declare const __VS_BUILD_COMMIT__: string | null;

export const BUILD_DATE = typeof __VS_BUILD_DATE__ === 'undefined' ? null : __VS_BUILD_DATE__;
export const BUILD_COMMIT = typeof __VS_BUILD_COMMIT__ === 'undefined' ? null : __VS_BUILD_COMMIT__;
