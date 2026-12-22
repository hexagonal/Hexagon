import Std

namespace Observe
-- Denotations include the two ways a pure, untracked observer may fail
-- to return a value. Later results are hypothetical, never forced eagerly.
inductive Out (A : Type) where
  | ok (value : A)
  | fault (reason : String)
  | diverge
  deriving DecidableEq, Repr

def bind (x : Out A) (k : A → Out B) : Out B :=
  match x with
  | .ok v => k v
  | .fault s => .fault s
  | .diverge => .diverge

structure Ops (A : Type) where
  eq : A → A → Out Bool
  cmp : A → A → Out Ordering
  display : A → Out String

-- Relate two different choices of the hidden payload type. This is
-- a property of operations, not an assumption of totality or blind Eq.
structure Compatible (R : A → B → Prop) (f : Ops A) (g : Ops B) : Prop where
  eq : ∀ {a b c d}, R a b → R c d → f.eq a c = g.eq b d
  cmp : ∀ {a b c d}, R a b → R c d → f.cmp a c = g.cmp b d
  display : ∀ {a b}, R a b → f.display a = g.display b

def never (_ : A) (_ : B) := False

theorem emptyRel (f : Ops A) (g : Ops B) : Compatible never f g :=
  ⟨fun h => False.elim h, fun h => False.elim h, fun h => False.elim h⟩

theorem identical (f : Ops A) : Compatible Eq f f :=
  ⟨by intros; subst_vars; rfl, by intros; subst_vars; rfl, by intros; subst_vars; rfl⟩

def option (f : Ops A) : Ops (Option A) where
  eq
    | none, none => .ok true
    | some x, some y => f.eq x y
    | _, _ => .ok false
  cmp
    | none, none => .ok .eq
    | some x, some y => f.cmp x y
    | none, some _ => .ok .lt
    | some _, none => .ok .gt
  display
    | none => .ok "None"
    | some x => bind (f.display x) fun s => .ok ("Some(" ++ s ++ ")")

inductive OptRel (R : A → B → Prop) : Option A → Option B → Prop
  | none : OptRel R none none
  | some : R a b → OptRel R (some a) (some b)

theorem optionLift {R : A → B → Prop} {f : Ops A} {g : Ops B} (h : Compatible R f g) :
    Compatible (OptRel R) (option f) (option g) := by
  constructor
  · intro _ _ _ _ x y
    cases x <;> cases y <;> first | rfl | exact h.eq (by assumption) (by assumption)
  · intro _ _ _ _ x y
    cases x <;> cases y <;> first | rfl | exact h.cmp (by assumption) (by assumption)
  · intro _ _ x
    cases x with
    | none => rfl
    | some t => simp only [option, h.display t]

-- Positions or ordered record segments. 'sep' is fixed by the public
-- product shape and may contain field labels, never hidden type names.
def join (sep : String) (f : Ops A) (g : Ops B) : Ops (A × B) where
  eq x y := bind (f.eq x.1 y.1) fun same => if same then g.eq x.2 y.2 else .ok false
  cmp x y := bind (f.cmp x.1 y.1) fun c => if c == .eq then g.cmp x.2 y.2 else .ok c
  display x := bind (f.display x.1) fun l =>
    bind (g.display x.2) fun r => .ok (l ++ sep ++ r)

def both (R : A → B → Prop) (S : C → D → Prop) (x : A × C) (y : B × D) :=
  R x.1 y.1 ∧ S x.2 y.2

theorem joinLift {R : A → B → Prop} {S : C → D → Prop}
    {f : Ops A} {g : Ops B} {i : Ops C} {j : Ops D}
    (u : Compatible R f g) (v : Compatible S i j) (s : String) :
    Compatible (both R S) (join s f i) (join s g j) := by
  constructor
  · intro _ _ _ _ x y
    simp only [join, u.eq x.1 y.1, v.eq x.2 y.2]
  · intro _ _ _ _ x y
    simp only [join, u.cmp x.1 y.1, v.cmp x.2 y.2]
  · intro _ _ x
    simp only [join, u.display x.1, v.display x.2]

-- For a known empty vector the other methods need no specification.
-- A witness is usable only for two empty inputs.
def emptyVec (xs : List A) (ys : List B) := xs = [] ∧ ys = []
def vector (other : Ops (List A)) : Ops (List A) where
  eq
    | [], [] => .ok true
    | x, y => other.eq x y
  cmp
    | [], [] => .ok .eq
    | x, y => other.cmp x y
  display
    | [] => .ok "[]"
    | xs => other.display xs

theorem emptyVector (f : Ops (List A)) (g : Ops (List B)) :
    Compatible emptyVec (vector f) (vector g) := by
  constructor
  · rintro a b c d ⟨rfl,rfl⟩ ⟨rfl,rfl⟩; rfl
  · rintro a b c d ⟨rfl,rfl⟩ ⟨rfl,rfl⟩; rfl
  · rintro a b ⟨rfl,rfl⟩; rfl

-- For any label order the caller's residual fields occur in two
-- possibly empty segments on either side of onClick.
def settings (l : Ops L) (r : Ops R) (o : Ops A) :=
  join ", onClick = " l (join ", " (option o) r)

def clear (x : L × R) : L × Option A × R := (x.1, none, x.2)

theorem sameSettings (l : Ops L) (r : Ops R) (f : Ops A) (g : Ops B) (x y : L × R) :
    (settings l r f).eq (clear x) (clear y) = (settings l r g).eq (clear x) (clear y) ∧
    (settings l r f).cmp (clear x) (clear y) = (settings l r g).cmp (clear x) (clear y) ∧
    (settings l r f).display (clear x) = (settings l r g).display (clear x) := by
  have h := joinLift (identical l)
    (joinLift (optionLift (emptyRel f g)) (identical r) ", ") ", onClick = "
  have k (z : L × R) : both Eq (both (OptRel (@never A B)) Eq) (clear z) (clear z) :=
    ⟨rfl, .none, rfl⟩
  exact ⟨h.eq (k x) (k y), h.cmp (k x) (k y), h.display (k x)⟩

-- The equivalence is preserved by a continuation that respects it.
-- Merely being a function with the right input/output types is weaker.
theorem forward {R : A → B → Prop} {S : C → D → Prop}
    {f : Ops C} {g : Ops D} (h : Compatible S f g)
    (u : A → C) (v : B → D) (preserves : ∀ a b, R a b → S (u a) (v b))
    (x y : A) (z w : B) (p : R x z) (q : R y w) :
    f.eq (u x) (u y) = g.eq (v z) (v w) :=
  h.eq (preserves x z p) (preserves y w q)

def labelInts (_ : List Int) := "ints"
def labelTexts (_ : List String) := "texts"
theorem distinguish : emptyVec ([] : List Int) ([] : List String) ∧
    labelInts [] ≠ labelTexts [] := by
  exact ⟨⟨rfl, rfl⟩, by decide⟩

end Observe
