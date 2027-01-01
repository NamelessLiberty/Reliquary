import { describe, expect, test } from "bun:test"
import { validateSchemaOnServer } from "../src/libs/schema-validator.ts"

describe("Reliquary Elysia server-side schema validator", () => {
    test("accepts valid v2 interactive schema", () => {
        const res = validateSchemaOnServer({
            version: 2,
            queries: [
                { id: "apps", targetAppId: "eleuthia", method: "GET", path: "/apps", trigger: "onLoad" },
            ],
            root: {
                id: "root",
                type: "Stack",
                children: [
                    { id: "h", type: "Header", children: ["{{ results.apps.title | default('Apps') }}"] },
                ],
            },
        })
        expect(res.ok).toBe(true)
    })

    test("blocks eval, constructor, dangerouslySetInnerHTML, javascript URLs, and onLoad mutations", () => {
        expect(
            validateSchemaOnServer({
                version: 2,
                root: { id: "r", type: "Text", children: ["{{ constructor.constructor('x')() }}"] },
            }).ok,
        ).toBe(false)

        expect(
            validateSchemaOnServer({
                version: 2,
                root: {
                    id: "r",
                    type: "Text",
                    props: { dangerouslySetInnerHTML: { __html: "<script>alert(1)</script>" } },
                },
            }).ok,
        ).toBe(false)

        expect(
            validateSchemaOnServer({
                version: 2,
                root: { id: "r", type: "Button", props: { href: "javascript:alert(1)" } },
            }).ok,
        ).toBe(false)

        expect(
            validateSchemaOnServer({
                version: 2,
                queries: [
                    { id: "q", targetAppId: "eleuthia", method: "DELETE", path: "/foo", trigger: "onLoad" },
                ],
                root: { id: "r", type: "Stack", children: [] },
            }).ok,
        ).toBe(false)

        expect(
            validateSchemaOnServer({
                version: 2,
                queries: [
                    { id: "q", targetAppId: "akaromi", method: "GET", path: "/ciphers/../auth/login", trigger: "onLoad" },
                ],
                root: { id: "r", type: "Stack", children: [] },
            }).ok,
        ).toBe(false)
    })
})
