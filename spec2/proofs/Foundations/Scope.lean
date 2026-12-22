import Foundations.Unifier
import Foundations.Exports

namespace Authority
open Visible Shape
-- Types and environments are already normalised by the current unifier.
-- A boundary is a cut between two nested scopes, not a source position.
abbrev Types := List Shape
def support (env : Types) := env.flatMap fv
def unchanged (env : Types) (s : Sub) := ∀ t ∈ env, act s t = t
def fixes (xs : List Nat) (s : Sub) := ∀ i ∈ xs, s i = hole i

theorem exactSupport (s : Sub) (t : Shape) :
    act s t = t ↔ fixes (fv t) s := by
  induction t with
  | hole i => simp [act,fv,fixes]
  | atom i => simp [act,fv,fixes]
  | app a b ha hb =>
    simp only [act,Shape.app.injEq,ha,hb,fv,fixes,List.mem_append,or_imp,forall_and]

theorem environment (s : Sub) (env : Types) :
    unchanged env s ↔ fixes (support env) s := by
  constructor
  · intro h i m
    obtain ⟨t,ht,hi⟩ := List.mem_flatMap.mp m
    exact (exactSupport s t).mp (h t ht) i hi
  · intro h t m
    exact (exactSupport s t).mpr fun i e => h _ (List.mem_flatMap.mpr ⟨t,m,e⟩)

-- Simple directed obligations for information forced by protected inputs.
-- E.g. the type of a field read from an outer p depends on p. A tuple made
-- from p and a local x does not force x from p.
abbrev Rules := List ExportCheck.Rule
def held (env : Types) (pins : List Nat) (deps : Rules) :=
  ExportCheck.close (support env ++ pins) deps

def allowed (env : Types) (pins : List Nat) (deps : Rules) (s : Sub) :=
  unchanged env s ∧ fixes pins s ∧ ExportCheck.closed (fun i => s i = hole i) deps

-- Exact for dependencies on fixedness, not arbitrary type family equations.
theorem protects (env : Types) (pins : List Nat) (deps : Rules) (s : Sub) :
    allowed env pins deps s → fixes (held env pins deps) s := by
  rintro ⟨e,f,d⟩
  apply (ExportCheck.closure _ _).2.2 _ _ d
  intro i m
  rcases List.mem_append.mp m with h|h
  · exact (environment _ _).mp e i h
  · exact f i h

-- Every variable outside the closure can change in at least one allowed
-- substitution. Changing all free variables together avoids assuming
-- that they are mutually independent.
theorem least (env : Types) (pins : List Nat) (deps : Rules) (i : Nat) :
    i ∈ held env pins deps ↔ ∀ s, allowed env pins deps s → s i = hole i := by
  refine ⟨fun h s ok => protects env pins deps s ok i h,?_⟩
  intro all
  let s : Sub := fun j => if j ∈ held env pins deps then hole j else atom 0
  have iff (j) : s j = hole j ↔ j ∈ held env pins deps := by
    unfold s
    split <;> simp_all
  obtain ⟨inSeed,closed,_⟩ := ExportCheck.closure (support env ++ pins) deps
  apply (iff i).mp
  apply all s
  exact ⟨(environment _ _).mpr (fun j m => (iff j).mpr (inSeed (List.mem_append_left _ m))),
    fun j m => (iff j).mpr (inSeed (List.mem_append_right _ m)),
    fun r m h => (iff _).mpr (closed r m (fun j u => (iff j).mp (h j u)))⟩

theorem monotone {a b : Types} {p q : List Nat} {d e : Rules}
    (s : support a ++ p ⊆ support b ++ q) (t : d ⊆ e) :
    held a p d ⊆ held b q e := by
  obtain ⟨incl,closed,_⟩ := ExportCheck.closure (support b ++ q) e
  exact fun i m => (ExportCheck.closure _ _).2.2 _ (fun _ u => incl (s u))
    (fun r u => closed r (t u)) i m

theorem order {a b : Types} {p q : List Nat} {d e : Rules}
    (s : (support a ++ p).Perm (support b ++ q)) (t : d.Perm e) (i : Nat) :
    i ∈ held a p d ↔ i ∈ held b q e :=
  ⟨fun m => monotone s.subset t.subset m,fun m => monotone s.symm.subset t.symm.subset m⟩

-- Captured t at 0, its width at 1. An independent local payload is 2.
#guard 1 ∈ held [hole 0] [] [([0],1)]
#guard 2 ∉ held [hole 0] [] [([0],1),([1,2],3)]
#guard 3 ∉ held [hole 0] [] [([0],1),([1,2],3)]
#guard 2 ∈ held [app (hole 0) (hole 2)] [] []
#guard 2 ∈ held [] [2] []
end Authority
