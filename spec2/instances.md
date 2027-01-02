# Instances and evidence

An **instance** establishes that a subject honours a [constraint](constraints.md). **Evidence** for a requirement identifies the instance and supplies its operations, implied types, base evidence and any evidence needed for its premises. An implementation may pass evidence as a parameter, specialise code or use another representation preserving the same behaviour.

```hexagon
constraint Listed<a: Show> =
    title(x: a) -> String = show(x)
    summary(x: a) -> String = "[" ++ title(x) ++ "]"

record Invoice derives (Show) = {reference: String}

honor Listed<Invoice> =
    title(x) = x.reference

let label = summary(Invoice({reference = "A17"}))
```

The result is `"[A17]"`. The instance overrides `title`. The inherited `summary` uses that override.

## Declaring an instance

Write `honor`, an optional list of instance parameters and a constraint name applied to a subject in angle brackets. The constraint name may be qualified. An instance is a module-level declaration. There are three forms after the head.

| Form | Meaning |
| --- | --- |
| End of declaration | Supply no bindings. Check that the instance is complete. |
| `=` and a nonempty indented block | Supply member bindings. |
| `= derive` | Request [compiler derivation](#compiler-derivation). |

For example, `honor Listed<Invoice>` alone would inherit both defaults if used in place of the instance above. It still requires `Show<Invoice>`. An indented implementation after a head without `=` is an error. Suggest inserting `=`. For an empty block after `=`, suggest removing it if no bindings are needed.

### Uniform heads

```hexagon
record Box(a) = {value: a}

honor<a: Listed> Listed<Box(a)> =
    title(box) = title(box.value)
```

Assume `Show<Box(a)>` is already available under `a: Show`. The premise `a: Listed` entails that requirement on `a`. It also supplies the operation used in the body.

Expand transparent aliases. The head must be a nominal type constructor, including an eligible built-in head, applied to distinct instance parameters. A constructor taking no arguments stands alone. Bind every instance parameter exactly once in the list after `honor` and use it exactly once as a direct argument of the head. Write a parameter without premises as a bare name here. Write one premise as `a: Show` or several as `a: (Ord, Show)`.

Each premise must be on a plain parameter of this head. Reject a premise on an application, product or projection, including `Item(a): Show`. [Member requirements](constraints.md#member-requirements) and function requirements have a different scope.

For example, suppose `Item(Nest(c))` is `Listing(Nest(Nest(c)))`. If displaying `Listing(a)` could require displaying `Item(a)`, a request to display `Listing(Nest(Int))` would require displaying `Listing(Nest(Nest(Int)))`, and so on. Each individual projection terminates. The evidence search would grow indefinitely.

| Example | Decision |
| --- | --- |
| `honor<a, b: Show> Display<Pair(a, b)>` | Legal head for a binary nominal `Pair`. |
| `honor Display<Box(Int)>` | Reject specialisation to one argument type. |
| `honor<a> Display<Box(Vector(a))>` | Reject a nested argument. |
| `honor<a> Display<Pair(a, a)>` | Reject the repeated parameter. |
| `honor<a> Display<a>` | Reject the missing nominal head. |

These are head checks. Each otherwise legal instance must also meet the ownership, availability, base and completion rules. A type alias introduces no new head. User declarations cannot provide instances for functions, structural records or tuples, including `Unit`.

## Coherence

Identify an instance by the resolved constraint declaration and the outer nominal constructor. Permit at most one provider for this pair in a program. Check across modules and across handwritten, built-in and derived providers. Parameter names, order of mentioning premises, different conditions and import aliases cannot distinguish providers. Reject duplicates even if no current call uses both.

An ordinary instance may be declared in the module declaring the constraint or the module declaring the outer type. A built-in type uses its designated home. Sharing a file, importing both declarations or owning a type appearing inside a foreign application grants no authority. Report the two declarations and their legal homes. For two external libraries, a client can write an ordinary operation or introduce a new nominal wrapper with its own instance.

Apply any narrower rule of the operation. In particular, only the type's declaring module can request structural derivation for its nominal records and unions. User code cannot implement or override [`Same`](values.md#derivation).

### Access to evidence and members

Find evidence in the current module and its transitive imports, including implicit imports. Follow an implied type's provider when its equation introduces a type from another module. A parameter supplied by the caller retains the caller's access to its evidence. Different paths to a declaration identify the same provider. Adding imports may change the set of visible names or introduce a conflict. It cannot select a replacement for an existing instance.

Check access to a member using the constraint **declaring that member**. Only that module can directly use a private constraint's members. Apply this check to references as values, qualified calls through either home, [dot calls](methods.md#selecting-the-operation) and calls through a bound. Exclude inaccessible declarations before counting candidates. Declaration order, availability and unsatisfied premises cannot remove a visible competitor.

A private base can supply evidence for public operations. An accessible ancestor reached through a private base remains accessible. A public default can use private operations in its defining module. Execution in another module must retain those bindings. An unrelated term of the same name in the client cannot receive the call.

An instance introduces no new unqualified term for its member. A bare reference in an implementation uses the same lexical binding as elsewhere in that module. Reserve the operation's spelling against an unrelated module-level binding in the implementing module, including for inherited and derived members. A public wrapper for a private operation needs its own name. For example, use `reference` for a wrapper that calls the private member `readRaw`. A [`widens` implementation](#completing-the-members) supplies the same operation.

## Resolving a requirement

Resolve a requirement on a particular subject as follows.

1. Expand aliases and reduce [established projections](implied-types.md#reducing-a-projection). Use evidence supplied by the environment for that same subject, including its transitive bases. All paths must agree. Preserve requirements on [complete products](products.md#requirements-on-complete-products) through discovery of further fields or positions.
2. For an established nominal head, select the unique provider. Substitute its actual arguments for its formal parameters and resolve each premise. For a structural product apply the specified structural rules. A known subject with no applicable rule or with an impossible premise fails. Do not try a wider subject or a different declaration to rescue the choice.
3. On an open subject retain the requirement. Do not choose a head by looking for an instance. On a rigid subject the declared evidence and the rules applicable to its known structure must suffice. An unresolved projection supplies no equation on its owner.
4. At a binding boundary apply [generalisation, determination and defaulting](foundations.md#generalisation-and-sharing). An inferred interface must express the remaining requirements. A written interface must supply them. Check any concrete choice at the type chosen, including marker requirements.

For example, if displaying `Box(a)` needs `Show` on `a`, an inferred function displaying such a box can require `a: Show`. A box with an unconditional display instance needs no such requirement. A function displaying a whole open record retains the whole record requirement. There is no general operation extracting evidence for a field from that requirement.

When validating an instance, establish each direct base on the complete subject using the instance's own premises and applicable providers. An instance cannot use its own claim to prove its bases. Check base cycles at [constraint declaration](constraints.md#bases). Ordinary conditional search descends into the arguments of the known head. Compiler derivation has its own [finite calculation](sums.md#recursive-derivation).

## Completing the members

Check each binding against a member declared directly in the constraint. Reject duplicates, unknown names and attempts to reimplement members of a base.

* Bind every [implied type](implied-types.md#instance-equations) exactly once, including in a constraint declaring only implied types. There is no default type binding.
* Implement every function without a default exactly once. A function with a default can be overridden once. Omission inherits the default. There is no `member = default` entry.
* An operation supplied by a `widens` declaration requires its explicit `member = widened` binding even when the member has a default. The instance cannot then end at the head. A binding without the corresponding implementation is invalid.

Establish all implied type bindings and function contracts before checking the function implementations. Instance construction executes no user computation. Supply an ordinary implementation with a parameter list and body, or bind the member directly to a function literal. Apply the [function literal test for recursive definitions](functions.md#recursive-definitions), including its treatment of grouping and pipes. A lambda, a subjectless `match` or a call capture qualifies. Reject a bare reference or an invocation computing a function.

For example, `title(x) = x.reference` and `title = x => x.reference` implement the same unary operation. Given a suitable binary function, `title = pad("#", _)` calls `pad` on each invocation. To forward to a unary function write `title(x) = nameOf(x)`. Reject `title = nameOf`.

Substitute the instance subject and its implied types in the contract. Preserve parameter order, arity and the complete result type. Check the implementation under the instance's premises and the [member's local requirements](constraints.md#member-requirements). It must work for every admitted choice. Check the inferred effects against the contract separately.

### Naming member variables

An implementation may annotate parameters and the result. Write the result with `:`. An annotation must match the contract. It cannot specialise a variable, change an effect contract, use a widening to match types or introduce assumptions.

```hexagon
constraint FoldAll<c> =
    foldAll(xs: c, init: b, f: (b, Int) -> b) -> b

record Bag = {items: Vector(Int)}

honor FoldAll<Bag> =
    foldAll(xs, init: t, f): t =
        var state: t = init
        for x in xs.items do
            state := f(state, x)
        state
```

Here `t` names the rigid variable called `b` in the declaration. Both integer and string accumulators are possible. Replacing `t` by `Int` in the implementation header would reject other legal callers.

1. The constraint subject and member variables are in lexical scope in the default body. In an instance the head parameters retain their own bindings. A name used in a constraint's signature does not by that spelling alone enter a separately written implementation.
2. Gather correspondences from the entire implementation header before checking the body. Expand aliases and reduce independently known projections. At an exposed position occupied by a member variable, a fresh type name can name that binder locally. Each fresh name names one binder. Each binder has at most one local name. A hole introduces no name. Existing names keep their bindings.
3. Match the ordinary type structure at other positions. A fresh name cannot absorb an entire product. Match a record remainder after the same set of fields, regardless of order, and a tuple remainder after the same prefix. Check the component types too.
4. Stop correspondence discovery at an unresolved projection. In `x: Item(t)`, check `t` using a correspondence established elsewhere in the header. Never infer an owner from the equality of two items. Reject conflicting annotations and suggest a fresh name when a lexical collision prevents the intended match.

### Defaults and overrides

Check each default once in the constraint declaration, with a rigid subject, abstract implied types, declared bases, local bounds and sibling contracts. For [method selection](methods.md#selecting-the-operation) the constraint being declared counts as a written bound on its subject. In the opening example `x.title()` selects the same member as `title(x)`. Preserve the resulting typing decisions, including operation selection, numeric choices and call marks.

Select all implementations before invoking any. A reference to a sibling on the same subject denotes the completed instance's implementation. Saving that function does not invoke it. A later call through the saved value uses the same implementation.

Consequently overriding `compare` also changes inherited `min` and `max` defined through it. An override `summary(x) = summary(x) ++ "!"` calls itself. The replaced body cannot be called through the member. Put reusable behaviour in an ordinary helper.

Omission is appropriate only when the body expresses a valid policy for every instance inheriting it. If a delivery fee depends on a decision each carrier must make, leave the fee required and default the total through it. An all-default constraint still requires an instance declaration.

Apply ordinary recursion rules to defaults and overrides. A rota can define each team's turn at a positive day by consulting the other team's turn at the preceding day, with fixed answers at day zero. The calls form a cycle and terminate. Calling each other on the unchanged day may diverge. The cycle itself neither rejects the declaration nor establishes totality. Enforce any separate guarantees.

### Effects of implementations

The declared arrow limits the effects an implementation may perform. It must accept all callbacks promised by the contract. Check the limit for every admitted callback effect by [comparing contracts](effect-contracts.md#comparing-contracts). A direct or dot call selecting a known implementation uses its checked effects. A call through abstract evidence or a member taken as a function value uses the declared contract. Apply the [exact call marks](calls.md#call-marks) at the invocation.

Within the group being checked, infer the effects of mutually dependent implementations together as for [recursive functions](effect-inference.md#recursive-functions). Use those inferred effects for direct and dot calls selecting an implementation in the group, including self calls, calls to later siblings and calls across instances. Check the call marks against the result. An inherited default keeps the effects inferred in the constraint declaration.

```hexagon
constraint Price<a> =
    amount(x: a) ->^ Int
    payable(x: a) ->^ Int = amount^(x)
    fixed(x: a) ->^ Int = 4

honor Price<Bill> =
    amount(x) = 3
```

For `bill: Bill`, `amount(bill)` returns 3 and `fixed(bill)` returns 4. The inherited `payable` was checked against the declaration of `amount`. It retains possible failure. Reject `payable(bill)` and accept `payable?(bill)`, which returns `Some(3)`.

If the instance itself supplies `payable(x) = amount(x)`, the call selects its non-failing sibling. Reject `amount^(x)` there. The direct call `payable(bill)` now returns 3. Reversing the two bindings has no effect.

After `let f = fixed`, reject `f(bill)` and accept `f?(bill)`, which returns `Some(4)`. In a generic function relying only on `a: Price`, calling `fixed` also requires a mark for expected failure. Later specialisation cannot change the checking of that function. Changing the checked effects of a default can change the marks required at direct calls to an instance inheriting it.

## Groups and availability

A standalone `honor C<T> = derive` is an automatic request, like an entry in a type declaration's `derives` list. Its request position is the standalone declaration. Every other standalone instance, including a bare head, forms an explicit group of one.

To declare an explicit group of one or more instances, write `honor` on its own followed by a nonempty indented list of instances without the leading keyword. Each item binds its own parameters. The group has no shared parameter list. An item may end at its head, supply bindings or request derivation. Even a single indented `= derive` item belongs to the explicit group.

```hexagon
honor
    Show<Leaf> =
        show(x) = show(x.value)
    Show<Tray> = derive
```

Assume `Leaf` has a displayable `value` and `Tray` is a nominal record in this module containing leaves. The group supplies both instances. A separate request to derive `Show` on `Tray` would be a duplicate.

Collect the group heads, premises, implied type bindings and member contracts together. Check the bodies against them. A call resolved through an instance in the group may instantiate its scheme afresh, including at changed type arguments. Check the premises at those arguments. The rule for [ordinary recursive functions](foundations.md#shared-names-and-requirements-in-recursive-functions) remains monomorphic within the recursive component.

Publish the group together at completion. Each outside provider needed by an explicit group, including for a base of a bare instance, must be available **strictly earlier**. A cycle through an explicit body requires every provider in the cycle to belong to the same explicit group. To bring an automatic request into the group, move it to a `= derive` item. Do not leave the original request in place.

For example, an automatic request for `Show<Tray>` can precede a handwritten `Show<Leaf>` it needs. The tray instance becomes available only when both are ready. An explicit group deriving the tray instance must include the leaf instance or follow it.

## Compiler derivation

A `derives` list on a nominal declaration requests a compiler-provided instance for each listed constraint. For example, `record Point derives (Eq) = {x: Int, y: Int}` requests structural equality. Alternatively, omit the list and write `honor Eq<Point> = derive` in the declaring module. The entire right-hand side is `derive`. No user-defined derivation declaration or selection by name is available.

Apply the [product](products.md#derived-operations) and [sum](sums.md#derived-operations) rules for supported operations, including their traversal orders. Structural `Ord` on a nominal type requires structural `Eq`. A handwritten `Ord` can accompany derived `Eq` if they agree. Derived `Same` permits a lawful handwritten `Eq` and retains its [additional requirements](values.md#derivation).

A derivation supplies exactly the required value members. Defaulted members inherit their checked bodies. Check the supplied set against the current constraint declaration. If a required operation gains a default, the derivation must cease supplying it. A request cannot invent an implied type binding.

Use the [recursive derivation calculation](sums.md#recursive-derivation) for requirements and availability, including forward references. Check any written premises against the resulting obligations. Account for every dependency, including base providers. Report the unavailable provider at a premature use. Never move a handwritten implementation earlier to make the use succeed.
