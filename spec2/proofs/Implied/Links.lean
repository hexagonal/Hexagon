import Implied.Layers
namespace ConstraintStudy
namespace Links
open Recipe Ty Fixed Layers

-- Rigid abstract owners are atoms in this equality model. Reduce known
-- instances first. Bare open projections retain their equations.
def bare : Ty → Bool
  | ask _ t => !(vars t).isEmpty
  | _ => false

def allow (p : Ty × Ty) : Bool :=
  !(bare p.1 || bare p.2)

def schedule (ps : Eqs) := wave (ps.filter allow)

theorem certificate (d : Table) (s : Env) (ps : Eqs) (h : holds d s ps) :
    run d s ∘ schedule ps = s :=
  represents _ _ _ (fun p m => h p (List.mem_filter.mp m).1)

theorem residual (d : Table) (s : Env) (ps : Eqs) :
    (holds d s ps → run d s ∘ schedule ps = s ∧
      holds d s (map d (schedule ps) ps)) ∧
    (holds d s (map d (schedule ps) ps) → holds d (run d s ∘ schedule ps) ps) := by
  rw [mapped]
  exact ⟨fun h => by rw [certificate d s ps h]; exact ⟨rfl,h⟩,id⟩

theorem reorder (d : Table) (ps qs : Eqs) (h : ps.Perm qs) :
    schedule ps = schedule qs ∧ (map d (schedule ps) ps).Perm (map d (schedule qs) qs) := by
  have e : schedule ps = schedule qs := (permuted d _ _ (h.filter allow)).1
  rw [e]
  exact ⟨rfl,h.map _⟩

-- Two stages, one answer name. An independent commitment enters as
-- an equality. All previously pending links must still be checked.
open Examples
def owner := atom 42
def entry := (x,item y)
def trail := [entry,(x,item owner)]
def nestedTrail := [entry,(x,item (optional owner))]
def here (p : Eqs) := schedule (reduce table p)
def nat := atom 3

theorem timing :
    wave (reduce table [entry]) 0 = item y ∧
    here [entry] 0 = x ∧ here [entry,(x,nat)] 0 = nat ∧
    here trail 0 = item owner ∧ here nestedTrail 0 = op (item owner) := by
  decide +kernel

theorem later (s : Env) (choice : Ty) :
    holds table s [entry,(x,choice)] ↔
      s 0 = run table s choice ∧ project table 0 (s 1) = run table s choice := by
  constructor
  · intro h
    have a : s 0 = project table 0 (s 1) := h entry (List.mem_cons_self ..)
    have b : s 0 = run table s choice := h (x,choice) (by simp)
    exact ⟨b,a.symm.trans b⟩
  · rintro ⟨a,b⟩ p hp
    simp only [List.mem_cons,List.not_mem_nil,or_false] at hp
    rcases hp with rfl|rfl
    · exact a.trans b.symm
    · exact a

theorem incompatible (s : Env) (bad : s 1 = op int) :
    ¬ holds table s [entry,(x,nat)] := by
  intro h
  have eq := ((later ..).mp h).2
  rw [bad] at eq
  change int = nat at eq
  contradiction

#guard here [entry,(x,op (item y))] 0 == op (item y)
#guard here [entry,(x,item (v 2))] 0 == x
#guard here problem 0 == x && here other 1 == y
#guard here [(x,item (zip y (v 2)))] 0 == pair (item y) (item (v 2))

-- General sharing closure on residual equations, after applying
-- substitutions to the enclosing environment and splitting rigid pairs.
def mentions (p : Ty × Ty) := vars p.1 ++ vars p.2
inductive Keep (ps : Eqs) (seed : Nat → Prop) : Nat → Prop
  | outer {i} : seed i → Keep ps seed i
  | across {p i j} : p ∈ ps → i ∈ mentions p → j ∈ mentions p →
    Keep ps seed i → Keep ps seed j

theorem least (ps : Eqs) (seed P : Nat → Prop)
    (initial : ∀ i, seed i → P i)
    (closed : ∀ p ∈ ps, ∀ i ∈ mentions p, ∀ j ∈ mentions p, P i → P j)
    (k : Nat) (h : Keep ps seed k) : P k := by
  induction h with
  | outer hi => exact initial _ hi
  | across hp hi hj _ ih => exact closed _ hp _ hi _ hj ih

theorem helpers (seed : Nat → Prop) (first : seed 0) :
    Keep [(item x,item y),(item y,item (v 2))] seed 2 := by
  have l : Keep [(item x,item y),(item y,item (v 2))] seed 1 :=
    .across (p:=(item x,item y)) (by simp) (by decide) (by decide) (.outer first)
  exact .across (p:=(item y,item (v 2))) (by simp) (by decide) (by decide) l
end Links
end ConstraintStudy
