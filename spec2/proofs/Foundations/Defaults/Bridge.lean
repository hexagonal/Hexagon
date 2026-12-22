import Foundations.Defaults.Observe

namespace Bridge
open Observe
inductive Form | option | vector deriving DecidableEq, Repr

-- A list models the ordered elements of a vector.
inductive Each (R : A → B → Prop) : List A → List B → Prop
  | nil : Each R [] []
  | cons : R x y → Each R xs ys → Each R (x :: xs) (y :: ys)

def veq (o : Ops A) : List A → List A → Out Bool
  | [], [] => .ok true
  | a::as, b::bs => bind (o.eq a b) fun b => if b then veq o as bs else .ok false
  | _, _ => .ok false

def vcmp (o : Ops A) : List A → List A → Out Ordering
  | [], [] => .ok .eq
  | [], _::_ => .ok .lt
  | _::_, [] => .ok .gt
  | a::as, b::bs => bind (o.cmp a b) fun c => if c == .eq then vcmp o as bs else .ok c

def parts (o : Ops A) : List A → Out (List String)
  | [] => .ok []
  | a::as => bind (o.display a) fun x => bind (parts o as) fun xs => .ok (x::xs)

def vec (o : Ops A) : Ops (List A) where
  eq := veq o
  cmp := vcmp o
  display xs := bind (parts o xs) fun ss => .ok ("[" ++ String.intercalate ", " ss ++ "]")

theorem vecLift {R : A → B → Prop} {f : Ops A} {g : Ops B} (h : Compatible R f g) :
    Compatible (Each R) (vec f) (vec g) := by
  constructor
  · intro a b c d x y
    change veq f a c = veq g b d
    induction x generalizing c d with
    | nil => cases y <;> rfl
    | cons p _ ih =>
      cases y with
      | nil => rfl
      | cons q ys => simp only [veq, h.eq p q, ih ys]
  · intro a b c d x y
    change vcmp f a c = vcmp g b d
    induction x generalizing c d with
    | nil => cases y <;> rfl
    | cons p _ ih =>
      cases y with
      | nil => rfl
      | cons q ys => simp only [vcmp, h.cmp p q, ih ys]
  · intro a b x
    have z : parts f a = parts g b := by
      induction x with
      | nil => rfl
      | cons p _ ih => simp only [parts, h.display p, ih]
    simp only [vec,z]

-- Pack two interpretations of the same syntax and relate corresponding values.
-- A public component uses the very same operations on both sides. A hidden
-- component may have unrelated types and completely unrelated dictionaries.
structure Pack where
  A : Type
  B : Type
  f : Ops A
  g : Ops B
  R : A → B → Prop

def Good (p : Pack) := Compatible p.R p.f p.g

def wrap (k : Form) (p : Pack) : Pack :=
  match k with
  | .option => ⟨Option p.A, Option p.B, option p.f, option p.g, OptRel p.R⟩
  | .vector => ⟨List p.A, List p.B, vec p.f, vec p.g, Each p.R⟩

def combine (key : String) (p q : Pack) : Pack :=
  ⟨p.A × q.A, p.B × q.B, join key p.f q.f, join key p.g q.g, both p.R q.R⟩

def fixed (o : Ops A) : Pack := ⟨A, A, o, o, Eq⟩
structure PublicOps where
  carrier : Type
  ops : Ops carrier

theorem wrapGood {p : Pack} (h : Good p) (k : Form) : Good (wrap k p) := by
  cases k
  · exact optionLift h
  · exact vecLift h

end Bridge
