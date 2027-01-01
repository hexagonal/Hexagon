import Implied.Recipe
namespace ConstraintStudy
namespace Fixed
open Recipe Ty
abbrev Eqs := List (Ty × Ty)
def holds (d : Table) (s : Env) (ps : Eqs) :=
  ∀ p ∈ ps, run d s p.1 = run d s p.2
def map (d : Table) (s : Env) (ps : Eqs) : Eqs :=
  ps.map fun p => (run d s p.1,run d s p.2)

theorem mapped (d : Table) (s e : Env) (ps : Eqs) :
    holds d s (map d e ps) ↔ holds d (run d s ∘ e) ps := by
  simp only [holds,map,List.forall_mem_map,compose]

-- Decompose matching rigid heads only. Two projections with equal answers
-- never yield an equation on their owners.
def crack (a b : Ty) : Eqs :=
  if a = b then [] else
    match a,b with
    | node i x y,node j u w =>
      if i = j then crack x u ++ crack y w else [(a,b)]
    | _,_ => [(a,b)]
termination_by sizeOf a

theorem splitPair (d : Table) (s : Env) (a b : Ty) :
    holds d s (crack a b) ↔ run d s a = run d s b := by
  cases a <;> cases b <;> rw [crack.eq_def] <;> split <;> try solve | simp_all [holds]
  rename_i i x y j u w _
  change holds d s (if i = j then crack x u ++ crack y w else [(node i x y,node j u w)]) ↔ _
  split
  · subst j
    have ap (l r : Eqs) : holds d s (l ++ r) ↔ holds d s l ∧ holds d s r := by
      simp only [holds,List.forall_mem_append]
    rw [ap,splitPair d s x u,splitPair d s y w]
    simp [run]
  · simp [holds]
termination_by sizeOf a

def reduce (d : Table) (ps : Eqs) : Eqs :=
  (map d v ps).flatMap fun p => crack p.1 p.2

theorem reduced (d : Table) (s : Env) (ps : Eqs) :
    holds d s (reduce d ps) ↔ holds d s ps := by
  have z (qs : Eqs) : holds d s (qs.flatMap fun p => crack p.1 p.2) ↔ holds d s qs := by
    induction qs with
    | nil => simp [holds]
    | cons p qs ih =>
      have ap (l r : Eqs) : holds d s (l ++ r) ↔ holds d s l ∧ holds d s r := by
        simp only [holds,List.forall_mem_append]
      rw [List.flatMap_cons,ap,splitPair,ih]
      simp [holds]
  rw [reduce,z,mapped]; rfl

def put (i : Nat) (t : Ty) : Env := fun j => if i = j then t else v j
theorem fixed (d : Table) (s : Env) (i : Nat) (t : Ty) :
    run d s ∘ put i t = s ↔ s i = run d s t := by
  constructor
  · intro h
    simpa [put] using (congrFun h i).symm
  · intro h; funext j
    by_cases e : i = j
    · subst j; simp [put,h]
    · simp [put,e,run]

theorem skip (d : Table) (i : Nat) (t u : Ty) (no : i ∉ vars u) :
    run d (put i t) u = run d v u := by
  induction u with
  | v n => simp [vars] at no; simp [run,put,no]
  | atom => rfl
  | node _ _ _ l r => simp [vars] at no; simp [run,l no.1,r no.2]
  | ask _ _ ih => simp [run,ih no]

-- Any strategy may supply this certificate. Names in the original block
-- can be consumed once. An equation may be retained without a choice.
def stepOK (ps : Eqs) (pool : List Nat) (i : Nat) (t : Ty) :=
  i ∈ pool ∧ i ∉ vars t ∧ ((v i,t) ∈ ps ∨ (t,v i) ∈ ps)

structure Pick (ps : Eqs) (pool : List Nat) where
  i : Nat
  t : Ty
  ok : stepOK ps pool i t

abbrev Policy := (ps : Eqs) → (pool : List Nat) → Option (Pick ps pool)
structure Result where
  sub : Env
  rest : Eqs

def solve (d : Table) (policy : Policy) (ps : Eqs) (pool : List Nat) : Result :=
  let qs := reduce d ps
  match policy qs pool with
  | none => ⟨v,qs⟩
  | some a =>
    let e := put a.i a.t
    let r := solve d policy (map d e qs) (pool.erase a.i)
    ⟨run d r.sub ∘ e, r.rest⟩
termination_by pool.length
decreasing_by
  rw [List.length_erase_of_mem a.ok.1]
  have := List.length_pos_of_mem a.ok.1
  omega

-- Exact residual judgement, even at a blocked result. The forward
-- implication exhibits factorisation through the computed substitution.
theorem principal (d : Table) (policy : Policy) (ps : Eqs) (pool : List Nat) (s : Env) :
    let r := solve d policy ps pool
    (holds d s ps → run d s ∘ r.sub = s ∧ holds d s r.rest) ∧
    (holds d s r.rest → holds d (run d s ∘ r.sub) ps) := by
  rw [solve]
  simp only
  split
  · exact ⟨fun h => ⟨rfl,(reduced ..).mpr h⟩,fun h => (reduced ..).mp h⟩
  · rename_i a _
    let e := put a.i a.t
    let qs := reduce d ps
    let child := solve d policy (map d e qs) (pool.erase a.i)
    have ih := principal d policy (map d e qs) (pool.erase a.i) s
    have comp : run d s ∘ (run d child.sub ∘ e) = run d (run d s ∘ child.sub) ∘ e :=
      funext fun _ => compose ..
    change (holds d s ps → run d s ∘ (run d child.sub ∘ e) = s ∧ holds d s child.rest) ∧
      (holds d s child.rest → holds d (run d s ∘ (run d child.sub ∘ e)) ps)
    rw [comp]
    constructor
    · intro h
      have q : holds d s qs := (reduced ..).mpr h
      have fix : run d s ∘ e = s := by
        apply (fixed ..).mpr
        rcases a.ok.2.2 with l|r
        · exact q _ l
        · exact (q _ r).symm
      have r := ih.1 ((mapped ..).mpr (by rw [fix]; exact q))
      change run d s ∘ child.sub = s ∧ holds d s child.rest at r
      rw [r.1]; exact ⟨fix,r.2⟩
    · intro h
      exact (reduced ..).mp ((mapped ..).mp (ih.2 h))
termination_by pool.length
decreasing_by
  rename_i z _ _
  rw [List.length_erase_of_mem z.ok.1]
  have := List.length_pos_of_mem z.ok.1
  omega

theorem emptyPrincipal (d : Table) (policy : Policy) (ps : Eqs) (pool : List Nat)
    (done : (solve d policy ps pool).rest = []) :
    let sub := (solve d policy ps pool).sub
    holds d (run d v ∘ sub) ps ∧ ∀ s, holds d s ps → run d s ∘ sub = s := by
  exact ⟨(principal d policy ps pool v).2 (by rw [done]; simp [holds]),
    fun s h => ((principal d policy ps pool s).1 h).1⟩
end Fixed
end ConstraintStudy
