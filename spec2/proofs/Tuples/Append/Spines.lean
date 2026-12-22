import Foundations.Scope
namespace Authority.Append
open Visible Shape

-- Well-kinded tuple spines. Zero is the empty spine. The application
-- constructor here is cons; the slots themselves can be open terms.
def pack : List Shape → Shape
  | [] => atom 0
  | a :: xs => app a (pack xs)

theorem mapped (ρ : Sub) (xs : List Shape) : act ρ (pack xs) = pack (xs.map (act ρ)) := by
  induction xs <;> simp_all [pack,act]

theorem inject {xs ys : List Shape} (h : pack xs = pack ys) : xs = ys := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp_all [pack]
  | cons a xs ih =>
    cases ys with
    | nil => contradiction
    | cons b ys => rw [(Shape.app.inj h).1,ih (Shape.app.inj h).2]

-- The same captured tuple feeds all uses. Each use has its own
-- independently instantiated payload and requested result.
structure Use where
  payload : Shape
  result : Shape
  deriving DecidableEq, Repr

def matchUse (ρ : Sub) (cs : List Shape) (u : Use) :=
  act ρ u.result = pack (cs ++ [act ρ u.payload])
def meaning (ρ : Sub) (t : Shape) (us : List Use) :=
  ∃ cs, act ρ t = pack cs ∧ ∀ u ∈ us, matchUse ρ cs u

-- A prefix of a known result supplies exactly the input components.
inductive Anchor (t : Shape) (us : List Use) (xs : List Shape) : Prop
  | input : t = pack xs → Anchor t us xs
  | result (u : Use) (last : Shape) : u ∈ us → u.result = pack (xs ++ [last]) → Anchor t us xs

theorem forced (a : Anchor t us xs) (ht : act ρ t = pack cs)
    (hu : ∀ u ∈ us, matchUse ρ cs u) : cs = xs.map (act ρ) := by
  cases a with
  | input e =>
    rw [e,mapped] at ht
    exact inject ht.symm
  | result u last m e =>
    have g := hu u m
    unfold matchUse at g
    rw [e,mapped,List.map_append,List.map_cons,List.map_nil] at g
    have k := congrArg List.dropLast (inject g)
    simpa using k.symm

def equations (t : Shape) (us : List Use) (xs : List Shape) : Equations :=
  (t,pack xs) :: us.map fun u => (u.result,pack (xs ++ [u.payload]))

theorem useEqs (ρ : Sub) (us : List Use) (xs : List Shape) :
    solves ρ (us.map fun u => (u.result,pack (xs ++ [u.payload]))) ↔
    ∀ u ∈ us, matchUse ρ (xs.map (act ρ)) u := by
  induction us with
  | nil => simp [solves]
  | cons u us ih =>
    rw [List.map_cons,solves,ih,mapped,List.map_append,List.map_cons,List.map_nil]
    simp [matchUse]

theorem exact (a : Anchor t us xs) (ρ : Sub) :
    solves ρ (equations t us xs) ↔ meaning ρ t us := by
  rw [equations,solves,mapped,useEqs]
  constructor
  · exact fun h => ⟨_,h⟩
  · rintro ⟨cs,h,k⟩
    have e := forced a h k
    subst cs
    exact ⟨h,k⟩

theorem joined (ρ : Sub) (p q : Equations) :
    solves ρ (p ++ q) ↔ solves ρ p ∧ solves ρ q := by
  induction p with
  | nil => simp [solves]
  | cons h p ih => simp only [List.cons_append,solves,ih,and_assoc]

-- 'other' includes ordinary constraints on the enclosing definition,
-- e.g. sharing through a callback or an equality between parameters.
def accepts (ρ : Sub) (other : Equations) (t : Shape) (us : List Use) :=
  solves ρ other ∧ meaning ρ t us

inductive Verdict (P : Sub → Prop) where
  | no (proof : ∀ ρ, ¬ P ρ)
  | yes (σ : Sub) (ok : P σ) (best : ∀ ρ, P ρ → ∀ i, act ρ (σ i) = ρ i)

def check (p : Equations) (P : Sub → Prop) (eq : ∀ ρ, solves ρ p ↔ P ρ) : Verdict P :=
  match solve p with
  | .ok σ h k => .yes σ ((eq _).mp h) (fun ρ m => k ρ ((eq _).mpr m))
  | .impossible f => .no (fun ρ h => f ρ ((eq _).mpr h))

def principal (a : Anchor t us xs) (other : Equations) : Verdict (fun ρ => accepts ρ other t us) :=
  check (other ++ equations t us xs) _ fun ρ => by rw [joined,exact a]; rfl

theorem anyAnchor (a : Anchor t us xs) (b : Anchor t vs ys) (same : us.Perm vs)
    (ρ : Sub) : solves ρ (equations t us xs) ↔ solves ρ (equations t vs ys) := by
  rw [exact a,exact b]
  simp only [meaning,same.mem_iff]

-- A complete input or result can be detected by structural inspection
-- after ordinary equations have propagated. No search over widths.
def spine : Shape → Option (List Shape)
  | atom 0 => some []
  | app x xs => (spine xs).map (x :: ·)
  | _ => none

theorem spineExact : ∀ t xs, spine t = some xs ↔ t = pack xs := by
  intro t
  induction t with
  | hole => intro xs; cases xs <;> simp [spine,pack]
  | atom n => intro xs; cases n <;> cases xs <;> simp [spine,pack]
  | app x t _ ih =>
    intro xs
    cases xs <;> simp [spine,Option.map_eq_some_iff,ih,pack] <;> grind

def findResult : List Use → Option (List Shape)
  | [] => none
  | u::us => match spine u.result with
    | some (a::xs) => some (a::xs).dropLast
    | _ => findResult us

def choose (t : Shape) (us : List Use) := spine t <|> findResult us

theorem chooses (t : Shape) (us : List Use) (xs : List Shape) :
    choose t us = some xs → Anchor t us xs := by
  unfold choose
  cases e : spine t with
  | some ys =>
    intro h
    have z : ys = xs := Option.some.inj h
    subst xs
    exact .input ((spineExact _ _).mp e)
  | none =>
    change findResult us = some xs → _
    induction us with
    | nil => simp [findResult]
    | cons u us ih =>
      rw [findResult]
      split
      next a ys g =>
        intro h
        cases h
        refine .result u ((a::ys).getLast (by simp)) (by simp) ?_
        rw [List.dropLast_concat_getLast]
        exact (spineExact _ _).mp g
      next =>
        intro h
        cases ih h with
        | input g => exact .input g
        | result v l m q => exact .result v l (List.mem_cons_of_mem _ m) q

-- An unanchored case returns none by policy, never a fabricated
-- proof of impossibility. It may have many concrete solutions.
def run (t : Shape) (us : List Use) (other : Equations) :
    Option (Verdict (fun ρ => accepts ρ other t us)) :=
  match h : choose t us with
  | none => none
  | some xs => some (principal (chooses t us xs h) other)
end Authority.Append
