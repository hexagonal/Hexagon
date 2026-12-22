import Foundations.Eligibility.Uses
namespace Eligibility.Anchors
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- Width equations can contain fresh holes, e.g. t = (p,q). They are not
-- determined by t until the equations hold. Unlike arbitrary new context
-- equations, these introduce no unprotected negative occurrences.
def VisibleBad (rs : Types) (more : Equations) :=
  blocked (eqTerms more) ⊆ support rs

theorem underRoot (rs : Types) (h : i ∈ support rs) (s : Sub)
    (k : Nat) (occ : k ∈ fv (s i)) : excluded s k rs := by
  obtain ⟨t,m,w⟩ := List.mem_flatMap.mp h
  apply (excludedIff ..).mpr
  refine ⟨t,m,?_⟩
  clear m
  induction t with
  | atom => contradiction
  | hole j =>
    have e : i = j := by simpa [fv] using w
    subst j; exact occ
  | app x y a b =>
    rw [act,fv,List.mem_append]
    exact (List.mem_append.mp w).imp a b

theorem eqSplit (ps more : Equations) : eqTerms (ps ++ more) = eqTerms ps ++ eqTerms more := by
  simp [eqTerms]

theorem absorb (h : VisibleBad (roots fixed out ps js) more) :
    support (roots fixed out (ps ++ more) js) ⊆ support (roots fixed out ps js) := by
  intro i m
  have showRoot (ps : Equations) :
      i ∈ support (roots fixed out ps js) ↔
        i ∈ support fixed ∨ i ∈ bad pos out ∨ i ∈ blocked (eqTerms ps) ∨
          i ∈ blocked (jobTerms js) := by
    have aux (xs : List Nat) : ((xs.map hole).flatMap fv) = xs := by
      induction xs <;> simp_all [fv]
    unfold roots protect support inspect blocked
    rw [List.flatMap_append,aux]
    simp
  rw [showRoot,eqSplit,show blocked (eqTerms ps ++ eqTerms more) =
      blocked (eqTerms ps) ++ blocked (eqTerms more) by simp [blocked],List.mem_append] at m
  by_cases z : i ∈ blocked (eqTerms more)
  · exact h z
  · rw [showRoot]
    grind

-- The original pre-cut roots suffice even with arbitrarily many later
-- width equations on shared tuples and arbitrarily many copies.
theorem widthUses (p : Principal (ps ++ more) js s) (ok : regular s)
    (h : VisibleBad (roots fixed out ps js) more)
    (v : Uses.ValidUses (ps ++ more) js (roots fixed out ps js) base us) :
    Uses.InstancesAt s (Uses.Required s fixed out) base us := by
  intro j
  obtain ⟨u,k,e⟩ := (one p v.1 _ _).mpr (v.2 j)
  refine ⟨u,fun i m => k i ?_,e⟩
  rcases List.mem_append.mp m with old|neg
  · exact already fixed out ps js s old
  have shared := ordinary p ok fixed out neg
  obtain ⟨t,w,a⟩ := List.mem_flatMap.mp shared
  obtain ⟨t,h',rfl⟩ := List.mem_map.mp w
  have grow (x : Shape) (a : i ∈ fv (act s x)) : ∃ j ∈ fv x, i ∈ fv (s j) := by
    induction x with
    | atom => contradiction
    | hole j => exact ⟨j,by simp [fv],a⟩
    | app x y l r =>
      rcases List.mem_append.mp a with left|right
      · obtain ⟨j,z,b⟩ := l left; exact ⟨j,List.mem_append_left _ z,b⟩
      · obtain ⟨j,z,b⟩ := r right; exact ⟨j,List.mem_append_right _ z,b⟩
  obtain ⟨j,f,m⟩ := grow t a
  exact underRoot _ (absorb h (List.mem_flatMap.mpr ⟨t,h',f⟩)) s i m

def width (n : Nat) (slots : List Nat) : Shape × Shape :=
  (hole n,pack (slots.map hole))

theorem lengths (ws : List (Nat × List Nat)) (rs : Types) :
    VisibleBad rs (ws.map fun p => width p.1 p.2) := by
  have a (ns : List Nat) : (ns.map hole).flatMap (bad pos) = [] := by
    induction ns <;> simp_all [bad]
  have eq : blocked (eqTerms (ws.map fun p => width p.1 p.2)) = [] := by
    induction ws with
    | nil => rfl
    | cons e es ih =>
      simp only [List.map_cons,eqTerms,List.flatMap_cons,blocked] at ih ⊢
      rw [List.flatMap_append,ih]
      simp [width,bad,a]
  unfold VisibleBad
  rw [eq]
  exact List.nil_subset _

-- Exact arity: the existing algorithm discharges the late widths. No
-- cancellation policy, choice backtracking or search for a width.
theorem exactArity (ws : List (Nat × List Nat))
    (yes : Net.solved (ps ++ ws.map fun p => width p.1 p.2) js = true)
    (typed : ∃ u, model (ps ++ ws.map fun p => width p.1 p.2) js u ∧ regular u)
    (fixed : Types) (out : Shape) (ι : Type) :
    let all := ps ++ ws.map fun p => width p.1 p.2
    ∃ s, Principal all js s ∧ ∀ base (us : ι → Sub),
      Uses.ValidUses all js (roots fixed out ps js) base us →
      Uses.InstancesAt s (Uses.Required s fixed out) base us := by
  rw [Net.solved,decision] at yes
  obtain ⟨s,p⟩ := existsPrincipal yes
  obtain ⟨u,m,r⟩ := typed
  exact ⟨s,p,fun _ _ v => widthUses p (regularMGU p m r) (lengths ws _) v⟩
end Eligibility.Anchors
