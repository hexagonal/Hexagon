import Std
namespace ConstraintStudy
namespace Faces

-- Resolved declaration identities, after alias expansion. Public opaque
-- constructors have public names. Their representation is absent here.
structure Name where
  home : Nat
  id : Nat
  exported : Bool

def see (client : Nat) (n : Name) : Prop := n.exported = true ∨ n.home = client

inductive Ty where
  | slot (i : Nat)
  | nominal (n : Name)
  | app (f arg : Ty)
  | project (p : Name) (owner : Ty)

open Ty
def ok (allowed : Name → Prop) : Ty → Prop
  | slot _ => True
  | nominal n => allowed n
  | app f x => ok allowed f ∧ ok allowed x
  | project p t => allowed p ∧ ok allowed t

def subst (s : Nat → Ty) : Ty → Ty
  | slot i => s i
  | nominal n => nominal n
  | app f x => app (subst s f) (subst s x)
  | project p t => project p (subst s t)

theorem substitute {A : Name → Prop} {s : Nat → Ty} {t : Ty}
    (h : ok A t) (slots : ∀ i, ok A (s i)) : ok A (subst s t) := by
  induction t with
  | slot i => exact slots i
  | nominal => exact h
  | app _ _ f x => exact ⟨f h.1, x h.2⟩
  | project _ _ ih => exact ⟨h.1, ih h.2⟩

theorem widen {A B : Name → Prop} (sub : ∀ n, A n → B n)
    {t : Ty} (h : ok A t) : ok B t := by
  induction t with
  | slot => trivial
  | nominal n => exact sub n h
  | app _ _ f x => exact ⟨f h.1, x h.2⟩
  | project p _ ih => exact ⟨sub p h.1, ih h.2⟩

-- The module can spell all three inputs. When the head and projection
-- are public, check the result template as a public type expression too.
def checked (home : Nat) (p h : Name) (body : Ty) :=
  see home p ∧ see home h ∧ ok (see home) body ∧
  (p.exported = true → h.exported = true → ok (fun n => n.exported = true) body)

theorem accessible {m c : Nat} {p h : Name} {body : Ty}
    (valid : checked m p h body) (hp : see c p) (hh : see c h) :
    ok (see c) body := by
  by_cases e : m = c
  · subst c
    exact valid.2.2.1
  · have shared (n : Name) (a : see m n) (b : see c n) : n.exported = true :=
      a.elim id fun u => b.resolve_right fun w => e (u.symm.trans w)
    exact widen (A := fun n => n.exported = true) (fun _ v => Or.inl v)
      (valid.2.2.2 (shared p valid.1 hp) (shared h valid.2.1 hh))

def applyArgs (h : Name) (xs : List Ty) := xs.foldl app (nominal h)

theorem parts {A : Name → Prop} (f : Ty) (xs : List Ty) :
    ok A (xs.foldl app f) ↔ ok A f ∧ ∀ x ∈ xs, ok A x := by
  induction xs generalizing f with
  | nil => simp
  | cons x xs ih =>
    rw [List.foldl_cons, ih]
    simp only [ok,List.forall_mem_cons,and_assoc]

-- Indexing the arguments is a property of the selected equation. An
-- unused index gets a variable. A prior scope check rules it out in body.
def env (xs : List Ty) (i : Nat) := xs[i]?.getD (slot i)

inductive Step (m : Nat) (p h : Name) (body : Ty) : Ty → Ty → Prop where
  | use (xs : List Ty) (law : checked m p h body) :
      Step m p h body (project p (applyArgs h xs)) (subst (env xs) body)
  | left {f g} (x) : Step m p h body f g → Step m p h body (app f x) (app g x)
  | right {x y} (f) : Step m p h body x y → Step m p h body (app f x) (app f y)
  | under {x y} (q) : Step m p h body x y → Step m p h body (project q x) (project q y)

theorem preserve {m c : Nat} {p h : Name} {body x y : Ty}
    (r : Step m p h body x y) (hx : ok (see c) x) : ok (see c) y := by
  induction r with
  | use xs valid =>
    obtain ⟨head,args⟩ := (parts (A:=see c) (nominal h) xs).mp hx.2
    apply substitute (accessible valid hx.1 head)
    intro i
    unfold env
    cases eq : xs[i]? with
    | none => trivial
    | some t => exact args t (List.mem_of_getElem? eq)
  | left _ _ ih => exact ⟨ih hx.1,hx.2⟩
  | right _ _ ih => exact ⟨hx.1,ih hx.2⟩
  | under _ _ ih => exact ⟨hx.1,ih hx.2⟩

inductive Steps : Ty → Ty → Prop where
  | refl (x) : Steps x x
  | more {m p h body x y z} : Steps x y → Step m p h body y z → Steps x z

theorem chain {c : Nat} {x y : Ty} (r : Steps x y) (hx : ok (see c) x) :
    ok (see c) y := by
  induction r with
  | refl => exact hx
  | more _ step ih => exact preserve step (ih hx)

-- Excluding a private constructor only at the root is insufficient.
theorem opaqueArgument (m c : Nat) (different : m ≠ c) :
    let box : Name := ⟨m,0,true⟩
    let secret : Name := ⟨m,1,false⟩
    see c box ∧ ¬ ok (see c) (app (nominal box) (nominal secret)) := by
  simp [see,ok,different]

-- A genuine client-owned private argument can be returned unchanged.
theorem identity (m c : Nat) (different : m ≠ c) :
    let secret := nominal ⟨c,0,false⟩
    let out := subst (env [secret]) (slot 0)
    ok (see c) out ∧ ¬ ok (see m) out := by
  simp [subst,env,see,ok,Ne.symm different]
end Faces
end ConstraintStudy
