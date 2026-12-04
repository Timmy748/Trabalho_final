/**
 * Pure functional, immutable compressed prefix tree (Radix Tree) for HTTP route matching.
 */

export interface RadixEntry<T> {
  readonly value: T;
}

export interface RadixParamChild<T> {
  readonly paramName: string;
  readonly node: RadixNode<T>;
}

export interface RadixNode<T> {
  readonly prefix: string;
  readonly entry?: RadixEntry<T>;
  readonly staticChildren: readonly RadixNode<T>[];
  readonly paramChild?: RadixParamChild<T>;
}

export interface MatchedRoute<T> {
  readonly matched: true;
  readonly value: T;
  readonly params: Readonly<Record<string, string>>;
}

export interface UnmatchedRoute {
  readonly matched: false;
}

export type MatchResult<T> = MatchedRoute<T> | UnmatchedRoute;

type RouteToken =
  | { readonly kind: 'static'; readonly text: string }
  | { readonly kind: 'param'; readonly name: string };

interface TokenizeState {
  readonly tokens: readonly RouteToken[];
  readonly pendingStatic: string;
  readonly seenParams: ReadonlySet<string>;
}

const UNMATCHED: UnmatchedRoute = Object.freeze({ matched: false });

const createNode = <T>(
  prefix: string,
  staticChildren: readonly RadixNode<T>[],
  entry?: RadixEntry<T>,
  paramChild?: RadixParamChild<T>,
): RadixNode<T> =>
  Object.freeze({
    prefix,
    staticChildren: Object.freeze([...staticChildren]),
    ...(entry !== undefined ? { entry } : {}),
    ...(paramChild !== undefined ? { paramChild } : {}),
  });

const normalizePath = (rawPath: string): string => {
  const withLeadingSlash = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
};

const safeDecodeURIComponent = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const commonPrefixLength = (a: string, b: string, index = 0): number => {
  if (index >= a.length || index >= b.length || a[index] !== b[index]) {
    return index;
  }
  return commonPrefixLength(a, b, index + 1);
};

const flushStaticToken = (
  tokens: readonly RouteToken[],
  staticText: string,
): readonly RouteToken[] =>
  staticText.length > 0 ? [...tokens, Object.freeze({ kind: 'static', text: staticText })] : tokens;

const tokenizePath = (normalizedPath: string): readonly RouteToken[] => {
  if (normalizedPath === '/') {
    return Object.freeze([]);
  }

  const segments = normalizedPath.slice(1).split('/');
  const initialState: TokenizeState = {
    tokens: [],
    pendingStatic: '',
    seenParams: new Set<string>(),
  };

  const finalState = segments.reduce<TokenizeState>(
    (state: TokenizeState, segment: string, index: number): TokenizeState => {
      const separator = index > 0 ? '/' : '';

      if (segment.startsWith(':')) {
        const paramName = segment.slice(1);
        if (paramName.length === 0 || paramName.includes(':')) {
          throw new Error(
            `Invalid route parameter segment "${segment}" in path "${normalizedPath}"`,
          );
        }
        if (state.seenParams.has(paramName)) {
          throw new Error(
            `Duplicate parameter name ":${paramName}" in route path "${normalizedPath}"`,
          );
        }
        const staticBefore = `${state.pendingStatic}${separator}`;
        const nextTokens = [
          ...flushStaticToken(state.tokens, staticBefore),
          Object.freeze({ kind: 'param' as const, name: paramName }),
        ];
        return {
          tokens: nextTokens,
          pendingStatic: '',
          seenParams: new Set<string>([...state.seenParams, paramName]),
        };
      }

      return {
        tokens: state.tokens,
        pendingStatic: `${state.pendingStatic}${separator}${segment}`,
        seenParams: state.seenParams,
      };
    },
    initialState,
  );

  return Object.freeze(flushStaticToken(finalState.tokens, finalState.pendingStatic));
};

const replaceChildAt = <T>(
  children: readonly RadixNode<T>[],
  index: number,
  replacement: RadixNode<T>,
): readonly RadixNode<T>[] =>
  Object.freeze(
    children.map((child: RadixNode<T>, currentIndex: number): RadixNode<T> =>
      currentIndex === index ? replacement : child,
    ),
  );

const insertSortedChild = <T>(
  children: readonly RadixNode<T>[],
  newChild: RadixNode<T>,
): readonly RadixNode<T>[] =>
  Object.freeze(
    [...children, newChild].toSorted((a: RadixNode<T>, b: RadixNode<T>): number =>
      a.prefix.localeCompare(b.prefix),
    ),
  );

const insertTokens = <T>(
  node: RadixNode<T>,
  tokens: readonly RouteToken[],
  value: T,
  normalizedPath: string,
): RadixNode<T> => {
  const firstToken = tokens[0];
  if (firstToken === undefined) {
    if (node.entry !== undefined) {
      throw new Error(`Duplicate route path: "${normalizedPath}"`);
    }
    return createNode(
      node.prefix,
      node.staticChildren,
      Object.freeze({ value }),
      node.paramChild,
    );
  }

  const rest = tokens.slice(1);

  if (firstToken.kind === 'param') {
    const existingParam = node.paramChild;
    if (existingParam !== undefined && existingParam.paramName !== firstToken.name) {
      throw new Error(
        `Conflicting parameter name at route "${normalizedPath}": existing ":${existingParam.paramName}" vs ":${firstToken.name}"`,
      );
    }
    const targetChild =
      existingParam !== undefined ? existingParam.node : createNode<T>('', []);
    const updatedParamNode = insertTokens(targetChild, rest, value, normalizedPath);
    const updatedParamChild: RadixParamChild<T> = Object.freeze({
      paramName: firstToken.name,
      node: updatedParamNode,
    });
    return createNode(node.prefix, node.staticChildren, node.entry, updatedParamChild);
  }

  const incomingText = firstToken.text;
  const incomingFirstChar = incomingText[0];
  if (incomingFirstChar === undefined) {
    return insertTokens(node, rest, value, normalizedPath);
  }
  const matchingIndex = node.staticChildren.findIndex(
    (child: RadixNode<T>): boolean => child.prefix.startsWith(incomingFirstChar),
  );

  if (matchingIndex === -1) {
    const freshChild = insertTokens(
      createNode<T>(incomingText, []),
      rest,
      value,
      normalizedPath,
    );
    return createNode(
      node.prefix,
      insertSortedChild(node.staticChildren, freshChild),
      node.entry,
      node.paramChild,
    );
  }

  const existingChild = node.staticChildren[matchingIndex];
  if (existingChild === undefined) {
    throw new Error(`Unexpected missing static child at index ${matchingIndex}`);
  }

  const cpLen = commonPrefixLength(existingChild.prefix, incomingText);

  if (cpLen === existingChild.prefix.length && cpLen === incomingText.length) {
    const updatedChild = insertTokens(existingChild, rest, value, normalizedPath);
    return createNode(
      node.prefix,
      replaceChildAt(node.staticChildren, matchingIndex, updatedChild),
      node.entry,
      node.paramChild,
    );
  }

  if (cpLen === existingChild.prefix.length) {
    const remainingText = incomingText.slice(cpLen);
    const nextTokens: readonly RouteToken[] = [
      Object.freeze({ kind: 'static' as const, text: remainingText }),
      ...rest,
    ];
    const updatedChild = insertTokens(existingChild, nextTokens, value, normalizedPath);
    return createNode(
      node.prefix,
      replaceChildAt(node.staticChildren, matchingIndex, updatedChild),
      node.entry,
      node.paramChild,
    );
  }

  const commonPrefix = incomingText.slice(0, cpLen);
  const existingSuffixNode = createNode(
    existingChild.prefix.slice(cpLen),
    existingChild.staticChildren,
    existingChild.entry,
    existingChild.paramChild,
  );

  if (cpLen === incomingText.length) {
    const splitBase = createNode(commonPrefix, [existingSuffixNode]);
    const updatedSplit = insertTokens(splitBase, rest, value, normalizedPath);
    return createNode(
      node.prefix,
      replaceChildAt(node.staticChildren, matchingIndex, updatedSplit),
      node.entry,
      node.paramChild,
    );
  }

  const newBranchBase = createNode<T>(incomingText.slice(cpLen), []);
  const newBranch = insertTokens(newBranchBase, rest, value, normalizedPath);
  const splitChildren =
    existingSuffixNode.prefix.localeCompare(newBranch.prefix) <= 0
      ? [existingSuffixNode, newBranch]
      : [newBranch, existingSuffixNode];
  const splitNode = createNode(commonPrefix, splitChildren);

  return createNode(
    node.prefix,
    replaceChildAt(node.staticChildren, matchingIndex, splitNode),
    node.entry,
    node.paramChild,
  );
};

const matchStaticChildren = <T>(
  children: readonly RadixNode<T>[],
  remaining: string,
  params: Readonly<Record<string, string>>,
): MatchResult<T> => {
  const firstChar = remaining[0];
  if (firstChar === undefined) {
    return UNMATCHED;
  }
  const candidate = children.find((child: RadixNode<T>): boolean =>
    child.prefix.startsWith(firstChar),
  );
  if (candidate === undefined || !remaining.startsWith(candidate.prefix)) {
    return UNMATCHED;
  }
  return matchNode(candidate, remaining.slice(candidate.prefix.length), params);
};

const matchNode = <T>(
  node: RadixNode<T>,
  remaining: string,
  params: Readonly<Record<string, string>>,
): MatchResult<T> => {
  if (remaining.length === 0) {
    if (node.entry !== undefined) {
      return Object.freeze({
        matched: true,
        value: node.entry.value,
        params: Object.freeze({ ...params }),
      });
    }
    return UNMATCHED;
  }

  const staticMatch = matchStaticChildren(node.staticChildren, remaining, params);
  if (staticMatch.matched) {
    return staticMatch;
  }

  if (node.paramChild !== undefined && !remaining.startsWith('/')) {
    const slashIndex = remaining.indexOf('/');
    const rawSegment = slashIndex === -1 ? remaining : remaining.slice(0, slashIndex);
    const afterSegment = slashIndex === -1 ? '' : remaining.slice(slashIndex);
    const decodedValue = safeDecodeURIComponent(rawSegment);
    const nextParams: Readonly<Record<string, string>> = {
      ...params,
      [node.paramChild.paramName]: decodedValue,
    };
    return matchNode(node.paramChild.node, afterSegment, nextParams);
  }

  return UNMATCHED;
};

/**
 * Creates an empty immutable Radix Tree root node.
 */
export const createRadixTree = <T>(): RadixNode<T> => createNode<T>('/', []);

/**
 * Returns a new Radix Tree with the given route path and value inserted.
 * Does not mutate the input tree.
 */
export const insertRoute = <T>(root: RadixNode<T>, path: string, value: T): RadixNode<T> => {
  const normalizedPath = normalizePath(path);
  const tokens = tokenizePath(normalizedPath);
  return insertTokens(root, tokens, value, normalizedPath);
};

/**
 * Matches an incoming request path against the Radix Tree.
 * Static routes always take priority over parameter routes at the same depth,
 * with backtracking if a static branch fails deeper down.
 */
export const matchRoute = <T>(root: RadixNode<T>, path: string): MatchResult<T> => {
  const normalizedPath = normalizePath(path);
  return matchNode(root, normalizedPath.slice(1), {});
};
