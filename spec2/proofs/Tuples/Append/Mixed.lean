import Foundations.Choices.FieldsAtCut
namespace Cuts.Mixed
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Eligibility

-- id(t => (t append None)). An open source, a fresh result, and an
-- independent option payload. The two copies below share just the source.
def tag : Job := ⟨hole 0,⟨opt (hole 2),hole 1⟩⟩
def atTag : Cut := ⟨[],true,fn (hole 0) (hole 1),[tag],[]⟩

theorem pins (s u : Sub) : respects atTag s u ↔ s 0 = u 0 := by
  simp [respects,atTag,Cut.seeds,roots,protect,blocked,inspect,jobTerms,eqTerms,
    tag,bad,Eligibility.flip,Sharing.agreeOn,ExportCheck.closed,act]

def inst (xs : Types) (a : Shape) : Sub
  | 0 => pack xs
  | 1 => pack (xs ++ [opt a])
  | 2 => a
  | n => hole n

theorem valid (xs : Types) (a : Shape) : holds (inst xs a) tag := by
  exact ⟨xs,rfl,by intro u m; rw [List.mem_singleton.mp m]; rfl⟩

-- Any number of uses. Neither equality of the payloads nor equality
-- of the full results is forced by storing the computed function.
theorem differentPayloads {ι : Type} (xs : Types) (a : Shape) (b : ι → Shape) :
    holds (inst xs a) tag ∧ ∀ j, holds (inst xs (b j)) tag ∧
      respects atTag (inst xs a) (inst xs (b j)) ∧
      inst xs (b j) 1 = pack (xs ++ [opt (b j)]) :=
  ⟨valid ..,fun _ => ⟨valid ..,(pins ..).mpr rfl,rfl⟩⟩

-- Converse on the three observable slots, for every permitted copy.
theorem necessary {xs : Types} {a : Shape} (ok : respects atTag (inst xs a) u)
    (h : holds u tag) :
    u 0 = pack xs ∧ u 1 = pack (xs ++ [opt (u 2)]) := by
  have eq : pack xs = u 0 := (pins ..).mp ok
  obtain ⟨ys,s,m⟩ := h
  have same : xs = ys := inject (eq.trans s)
  subst ys
  exact ⟨eq.symm,m _ (List.mem_singleton_self _)⟩

-- Two uses plus the original, each with a separate ordinary result.
def two := [tag,⟨hole 0,⟨opt (hole 3),hole 4⟩⟩,⟨hole 0,⟨opt (hole 5),hole 6⟩⟩]
def examples := [(hole 0,pack [Mark.name]),(hole 4,pack [Mark.name,opt Mark.flag]),
                  (hole 6,pack [Mark.name,opt Mark.name])]
#guard solved examples two
#guard !solved ((hole 3,hole 5)::examples) two
#guard !solved ((hole 4,hole 6)::examples) two
#guard !solved ((hole 0,pack [])::examples) two
#guard !solved [] two

-- Combined theorem for a computed binding, already normalised, with
-- forward dependencies kept separate. Any admitted width extension with
-- well-formed types: the existing solver gives a principal solution,
-- uses respect post-resolution variance, and a permitted waiting decision
-- is identical at the original and every use.
theorem combine {ι α : Type} {fixed : Types} {out : Shape} {js : List Job}
    {deps : Rules} {need : Types} (pick : Types → Option α)
    (w : Cut.waits ⟨fixed,true,out,js,deps⟩ need)
    (ws : List (Nat × List Nat))
    (yes : Net.solved (ws.map fun p => Anchors.width p.1 p.2) js = true)
    (typed : ∃ u, model (ws.map fun p => Anchors.width p.1 p.2) js u ∧ regular u) :
    let all := ws.map fun p => Anchors.width p.1 p.2
    ∃ σ, Principal all js σ ∧ ∀ base (us : ι → Sub),
      model all js base → (∀ j, model all js (us j)) →
      (∀ j, respects ⟨fixed,true,out,js,deps⟩ base (us j)) →
      Uses.InstancesAt σ (Uses.Required σ fixed out) base us ∧
      ∀ j, answer pick need base = answer pick need (us j) := by
  obtain ⟨σ,p,h⟩ := Anchors.exactArity (ps := []) (js := js) ws yes typed fixed out ι
  refine ⟨σ,p,fun base us b u ok => ⟨h base us ⟨b,fun j => ⟨u j,?_⟩⟩,once w pick base us ok⟩⟩
  exact fun t m => ((ok j).1 t m).symm
end Cuts.Mixed
