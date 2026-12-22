import Values.Caching
namespace Content
open Caching
-- A representative includes every observable detail. For Map this can
-- be a stored key/value pair. Different layouts may have the same view.
variable {Raw View V E : Type}
def invariant (view : Raw → View) (f : Raw → V) :=
  ∀ a b, view a = view b → f a = f b

def compareView (view : Raw → View) (eq : View → View → Bool) (x y : Raw) :=
  eq (view x) (view y)

-- To preserve memoisation it suffices for a computation's entire outcome
-- to be determined by its view, provided the view comparison is sound.
theorem safe (view : Raw → View) (eq : View → View → Bool)
    (fine : ∀ a b, eq a b = true → a = b)
    (f : Raw → Answer V E) (h : invariant view f) :
    Sound (compareView view eq) f :=
  fun a b k => h a b (fine _ _ k)

-- Use the existing caching theorem, including the no-entry rule for
-- faults and the abstract divergent outcome.
theorem cache (view : Raw → View) (eq : View → View → Bool)
    (fine : ∀ a b, eq a b = true → a = b)
    (f : Raw → Answer V E) (h : invariant view f) (x : Raw)
    (m : Table Raw V) (v : Valid f m) :
    (call (compareView view eq) f x m).1 = f x ∧
    Valid f (call (compareView view eq) f x m).2 ∧
    ((∀ z, f x ≠ .ok z) → (call (compareView view eq) f x m).2 = m) :=
  Caching.correct (safe view eq fine f h) x v

-- Representation independence for same itself is essential. With a
-- reflexive same, no function distinguishing two layouts can remain.
theorem necessary (view : Raw → View) (same : Raw → Raw → Bool)
    (refl : ∀ x, same x x = true)
    (stable : ∀ x, invariant view (same x))
    (f : Raw → Answer V E) (law : Sound same f) : invariant view f := by
  intro a b h
  exact law a b ((stable a a b h).symm.trans (refl a))

-- If reflexivity is absent, any detector forces a stable same to
-- reject even a self-comparison for that logical value.
theorem bypass (view : Raw → View) (same : Raw → Raw → Bool)
    (stable : ∀ x, invariant view (same x))
    (f : Raw → Answer V E) (law : Sound same f)
    (a b : Raw) (key : view a = view b) (ne : f a ≠ f b) :
    same a a = false := by
  apply Bool.eq_false_iff.mpr
  intro k; exact ne (law a b ((stable a a b key).symm.trans k))

-- Distinct physical layouts inhabit one abstract type. A raw function
-- descends to this type exactly when it respects the abstraction.
def rel (view : Raw → View) : Setoid Raw where
  r a b := view a = view b
  iseqv := ⟨fun _ => rfl,fun h => h.symm,fun h k => h.trans k⟩

theorem descent (view : Raw → View) (f : Raw → V) :
    invariant view f ↔
      ∃ g : Quotient (rel view) → V, ∀ x, g (Quotient.mk _ x) = f x := by
  constructor
  · intro h; exact ⟨Quotient.lift f h,fun _ => rfl⟩
  · rintro ⟨g,h⟩ x y p
    rw [←h x,←h y]; exact congrArg g (Quotient.sound p)

-- A compact Set/Map example. Assume the list is already in key order.
-- The layout flag is a physical distinction. The entries carry e.g.
-- retained decimal places, even when numerical equality is coarser.
abbrev ReprKey := List (Nat × Nat) × Bool
def viewOf (x : ReprKey) := x.1
def peek (x : ReprKey) : Answer Bool Unit := .ok x.2
def a : ReprKey := ([(5,1)],true)
def b : ReprKey := ([(5,1)],false)
def c : ReprKey := ([(5,2)],true)
def sam := compareView viewOf (· == ·)
#guard sam a b
#guard !sam a c
#guard (call sam peek b (call sam peek a []).2).1 != peek b
#guard (a == a) && !(a == b)
theorem noPeek : ¬ invariant viewOf peek := by
  intro h; have k := h a b rfl; contradiction

-- A normal result cached for the first key must agree with the second
-- computation if memoisation is to be transparent on this two-call trace.
theorem twoCalls {K V E : Type} (s : K → K → Bool) (f : K → Answer V E)
    (x y : K) (v : V) (ok : f x = .ok v) (hit : s y x = true)
    (correctPair : (call s f y (call s f x []).2).1 = f y) : f x = f y := by
  simpa [call,find,ok,hit] using correctPair
end Content
