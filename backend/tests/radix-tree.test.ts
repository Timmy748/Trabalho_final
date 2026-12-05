import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRadixTree,
  insertRoute,
  matchRoute,
  type RadixNode,
} from '../src/core/router/radix-tree.ts';

const buildTree = <T>(routes: readonly (readonly [string, T])[]): RadixNode<T> =>
  routes.reduce<RadixNode<T>>(
    (tree, [path, value]) => insertRoute(tree, path, value),
    createRadixTree<T>(),
  );

describe('radix tree router', () => {
  it('matches static routes and splits compressed prefixes cleanly', () => {
    const tree = buildTree([
      ['/', 'root'],
      ['/courses', 'courses-list'],
      ['/categories', 'categories-list'],
      ['/courses/featured', 'courses-featured'],
      ['/courses/free', 'courses-free'],
      ['/auth/login', 'auth-login'],
      ['/auth/logout', 'auth-logout'],
    ]);

    assert.deepEqual(matchRoute(tree, '/'), {
      matched: true,
      value: 'root',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/courses'), {
      matched: true,
      value: 'courses-list',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/categories'), {
      matched: true,
      value: 'categories-list',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/courses/featured'), {
      matched: true,
      value: 'courses-featured',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/courses/free'), {
      matched: true,
      value: 'courses-free',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/auth/login'), {
      matched: true,
      value: 'auth-login',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/auth/logout'), {
      matched: true,
      value: 'auth-logout',
      params: {},
    });
  });

  it('extracts single and multiple dynamic route parameters', () => {
    const tree = buildTree([
      ['/courses/:slug', 'course-detail'],
      ['/lessons/:slug/stream/:file', 'lesson-stream'],
      ['/plans/:plan_id/courses/:course_id', 'plan-course'],
      ['/:tenant/dashboard', 'tenant-dashboard'],
    ]);

    assert.deepEqual(matchRoute(tree, '/courses/typescript-101'), {
      matched: true,
      value: 'course-detail',
      params: { slug: 'typescript-101' },
    });
    assert.deepEqual(matchRoute(tree, '/lessons/intro-ts/stream/master.m3u8'), {
      matched: true,
      value: 'lesson-stream',
      params: { slug: 'intro-ts', file: 'master.m3u8' },
    });
    assert.deepEqual(matchRoute(tree, '/plans/pro/courses/42'), {
      matched: true,
      value: 'plan-course',
      params: { plan_id: 'pro', course_id: '42' },
    });
    assert.deepEqual(matchRoute(tree, '/acme/dashboard'), {
      matched: true,
      value: 'tenant-dashboard',
      params: { tenant: 'acme' },
    });
  });

  it('prioritizes static segments over :param regardless of insertion order', () => {
    const paramFirst = buildTree([
      ['/users/:user_id', 'user-by-id'],
      ['/users/me', 'user-me'],
      ['/lessons/:lesson_id', 'lesson-by-id'],
      ['/lessons/bulk-publish', 'lessons-bulk-publish'],
    ]);

    assert.deepEqual(matchRoute(paramFirst, '/users/me'), {
      matched: true,
      value: 'user-me',
      params: {},
    });
    assert.deepEqual(matchRoute(paramFirst, '/users/42'), {
      matched: true,
      value: 'user-by-id',
      params: { user_id: '42' },
    });
    assert.deepEqual(matchRoute(paramFirst, '/lessons/bulk-publish'), {
      matched: true,
      value: 'lessons-bulk-publish',
      params: {},
    });
    assert.deepEqual(matchRoute(paramFirst, '/lessons/99'), {
      matched: true,
      value: 'lesson-by-id',
      params: { lesson_id: '99' },
    });

    const staticFirst = buildTree([
      ['/users/me', 'user-me'],
      ['/users/:user_id', 'user-by-id'],
      ['/lessons/bulk-publish', 'lessons-bulk-publish'],
      ['/lessons/:lesson_id', 'lesson-by-id'],
    ]);

    assert.deepEqual(matchRoute(staticFirst, '/users/me'), {
      matched: true,
      value: 'user-me',
      params: {},
    });
    assert.deepEqual(matchRoute(staticFirst, '/users/42'), {
      matched: true,
      value: 'user-by-id',
      params: { user_id: '42' },
    });
  });

  it('backtracks to :param branch when static prefix partially matches or fails deeper down', () => {
    const tree = buildTree([
      ['/courses/featured/intro', 'featured-intro'],
      ['/courses/free', 'free-courses'],
      ['/courses/:slug', 'course-detail'],
      ['/courses/:slug/lessons', 'course-lessons'],
      ['/users/me/settings', 'me-settings'],
      ['/users/member', 'member'],
      ['/users/:user_id/profile', 'user-profile'],
      ['/a/b/c', 'a-b-c'],
      ['/a/:p1/d', 'a-p1-d'],
      ['/:p0/b/d', 'p0-b-d'],
      ['/:p0/:p1/e', 'p0-p1-e'],
    ]);

    // Partial static prefix match ('feat' shares prefix with 'featured') -> backtracks to :slug
    assert.deepEqual(matchRoute(tree, '/courses/feat'), {
      matched: true,
      value: 'course-detail',
      params: { slug: 'feat' },
    });

    // Full static segment 'featured' matches, then '/lessons' fails '/intro' -> backtracks to :slug/lessons
    assert.deepEqual(matchRoute(tree, '/courses/featured/lessons'), {
      matched: true,
      value: 'course-lessons',
      params: { slug: 'featured' },
    });

    // Static split 'me' -> 'mber' and '/settings' fails '/profile' -> backtracks to :user_id/profile
    assert.deepEqual(matchRoute(tree, '/users/me/profile'), {
      matched: true,
      value: 'user-profile',
      params: { user_id: 'me' },
    });

    // Multi-level backtracking across two depth levels
    assert.deepEqual(matchRoute(tree, '/a/b/e'), {
      matched: true,
      value: 'p0-p1-e',
      params: { p0: 'a', p1: 'b' },
    });
  });

  it('detects duplicate routes and conflicting parameter names', () => {
    const base = buildTree([
      ['/', 'root'],
      ['/courses', 'courses'],
      ['/users/:user_id', 'user'],
      ['/plans/:plan_id/courses/:course_id', 'plan-course'],
    ]);

    assert.throws(() => insertRoute(base, '/', 'dup-root'), /Duplicate route/);
    assert.throws(() => insertRoute(base, '/courses', 'dup-courses'), /Duplicate route/);
    assert.throws(() => insertRoute(base, '/courses/', 'dup-courses-slash'), /Duplicate route/);
    assert.throws(() => insertRoute(base, '/users/:user_id', 'dup-user'), /Duplicate route/);

    assert.throws(
      () => insertRoute(base, '/users/:id', 'conflict-user'),
      /Conflicting parameter name/,
    );
    assert.throws(
      () => insertRoute(base, '/users/:id/posts', 'conflict-nested'),
      /Conflicting parameter name/,
    );
    assert.throws(
      () => insertRoute(base, '/plans/:plan_id/courses/:other_id', 'conflict-second-param'),
      /Conflicting parameter name/,
    );
    assert.throws(
      () => insertRoute(base, '/courses/:id/lessons/:id', 'dup-param-in-path'),
      /Duplicate parameter name/,
    );
    assert.throws(
      () => insertRoute(base, '/users/:', 'empty-param'),
      /Invalid route parameter/,
    );
  });

  it('returns { matched: false } for non-matching routes', () => {
    const emptyTree = createRadixTree<string>();
    assert.deepEqual(matchRoute(emptyTree, '/'), { matched: false });
    assert.deepEqual(matchRoute(emptyTree, '/courses'), { matched: false });

    const tree = buildTree([
      ['/courses', 'courses'],
      ['/courses/featured', 'featured'],
      ['/lessons/:slug/stream/:file', 'stream'],
    ]);

    assert.deepEqual(matchRoute(tree, '/'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/cour'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/courses-extra'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/courses/featured/extra'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/courses/unknown'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/lessons/intro'), { matched: false });
    assert.deepEqual(matchRoute(tree, '/lessons/intro/stream'), { matched: false });
  });

  it('normalizes trailing and duplicate slashes consistently', () => {
    const tree = buildTree([
      ['/courses/', 'courses'],
      ['categories', 'categories'],
      ['//users///:user_id/', 'user'],
    ]);

    assert.deepEqual(matchRoute(tree, '/courses'), {
      matched: true,
      value: 'courses',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/courses/'), {
      matched: true,
      value: 'courses',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/categories/'), {
      matched: true,
      value: 'categories',
      params: {},
    });
    assert.deepEqual(matchRoute(tree, '/users/abc/'), {
      matched: true,
      value: 'user',
      params: { user_id: 'abc' },
    });
    assert.deepEqual(matchRoute(tree, '///'), { matched: false });
  });

  it('decodes URI param values safely without crashing on malformed sequences', () => {
    const tree = buildTree([
      ['/courses/:slug', 'course'],
      ['/lessons/:slug/stream/:file', 'stream'],
    ]);

    assert.deepEqual(matchRoute(tree, '/courses/hello%20world%2B1'), {
      matched: true,
      value: 'course',
      params: { slug: 'hello world+1' },
    });
    assert.deepEqual(matchRoute(tree, '/courses/a%2Fb'), {
      matched: true,
      value: 'course',
      params: { slug: 'a/b' },
    });
    assert.deepEqual(matchRoute(tree, '/lessons/programa%C3%A7%C3%A3o/stream/seg%2001.ts'), {
      matched: true,
      value: 'stream',
      params: { slug: 'programação', file: 'seg 01.ts' },
    });

    // Malformed percent encoding should fall back safely instead of throwing URIError
    assert.deepEqual(matchRoute(tree, '/courses/%E0%A4%A'), {
      matched: true,
      value: 'course',
      params: { slug: '%E0%A4%A' },
    });
  });

  it('keeps trees strictly immutable across insertions and handles falsy/undefined values', () => {
    const t0 = createRadixTree<string | undefined>();
    const t1 = insertRoute(t0, '/a', 'alpha');
    const t2 = insertRoute(t1, '/b', undefined);

    assert.deepEqual(matchRoute(t0, '/a'), { matched: false });
    assert.deepEqual(matchRoute(t1, '/a'), { matched: true, value: 'alpha', params: {} });
    assert.deepEqual(matchRoute(t1, '/b'), { matched: false });
    assert.deepEqual(matchRoute(t2, '/b'), { matched: true, value: undefined, params: {} });

    assert.equal(Object.isFrozen(t0), true);
    assert.equal(Object.isFrozen(t2), true);
    const result = matchRoute(t1, '/a');
    assert.equal(Object.isFrozen(result), true);
    if (result.matched) {
      assert.equal(Object.isFrozen(result.params), true);
    }
  });
});
